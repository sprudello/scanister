package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.catalog.CatalogService;
import ch.sprudello.scanister.collection.FindService;
import ch.sprudello.scanister.collection.WishlistService;
import ch.sprudello.scanister.common.JsonBody;
import ch.sprudello.scanister.feed.FeedService;
import ch.sprudello.scanister.photos.PhotoRepository;
import ch.sprudello.scanister.photos.PhotoService;
import com.webauthn4j.converter.util.ObjectConverter;
import java.time.Clock;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Idempotent client mutation sync (E2-S3): applies catalog/find mutations from the offline outbox
 * exactly once per (user, clientMutationId) and replays the stored result for repeats. Photo
 * validation and disk writes happen outside the DB transaction; only the entity inserts and the
 * idempotency row run in one {@link TransactionTemplate} so a failure rolls back entities and the
 * recorded sync changes. Uploaded photo files are deleted explicitly on any failure after they were
 * written because they live on disk.
 */
@Service
public class MutationService {

  private static final Set<String> SUPPORTED_TYPES =
      Set.of(
          "CREATE_BRAND",
          "CREATE_FLAVOUR",
          "CREATE_EDITION",
          "ATTACH_EAN",
          "REASSIGN_EAN",
          "CREATE_FIND",
          "CREATE_EDITION_FIND",
          "ADD_EDITION_PHOTO",
          "WISHLIST_ADD",
          "WISHLIST_REMOVE");

  /** Base64 length bound for one photo variant; decoded bytes are bounded by PhotoService. */
  private static final int MAX_PHOTO_BASE64_LENGTH = 500_000;

  private final MutationRepository mutationRepository;
  private final CatalogService catalogService;
  private final FindService findService;
  private final PhotoService photoService;
  private final WishlistService wishlistService;
  private final Clock clock;
  private final TransactionTemplate transactionTemplate;
  private final AchievementService achievementService;
  private final FeedService feedService;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public MutationService(
      MutationRepository mutationRepository,
      CatalogService catalogService,
      FindService findService,
      PhotoService photoService,
      WishlistService wishlistService,
      PlatformTransactionManager transactionManager,
      Clock clock,
      AchievementService achievementService,
      FeedService feedService) {
    this.mutationRepository = mutationRepository;
    this.catalogService = catalogService;
    this.findService = findService;
    this.photoService = photoService;
    this.wishlistService = wishlistService;
    this.transactionTemplate = new TransactionTemplate(transactionManager);
    this.clock = clock;
    this.achievementService = achievementService;
    this.feedService = feedService;
  }

  /**
   * Applies the mutation or replays its stored result. Throws ApiExceptions for all contract
   * errors.
   */
  public Map<String, Object> applyMutation(AuthUser user, Map<String, Object> body) {
    String clientMutationId =
        validateClientMutationId(JsonBody.strictString(body, "clientMutationId"));
    String type = JsonBody.strictString(body, "type");
    if (type == null || !SUPPORTED_TYPES.contains(type)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Unsupported mutation type");
    }

    // Idempotency lookup before payload/photo validation: a known clientMutationId replays its
    // stored result without validating or decoding anything. A type mismatch is rejected.
    Optional<String> stored = mutationRepository.findResultJson(user.id(), clientMutationId);
    if (stored.isPresent()) {
      StoredResult storedResult = parseStoredResult(stored.get());
      // Legacy rows store the raw result without a type wrapper: replay them using the request
      // type instead of rejecting. Only an explicit different stored type is a mismatch.
      if (storedResult.type() != null && !type.equals(storedResult.type())) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST,
            "VALIDATION_ERROR",
            "clientMutationId was used for a different mutation type");
      }
      return response(
          "replayed",
          clientMutationId,
          storedResult.type() != null ? storedResult.type() : type,
          storedResult.result());
    }

    Object payloadValue = body.get("payload");
    Map<String, Object> payload;
    if (payloadValue == null) {
      payload = Map.of();
    } else if (payloadValue instanceof Map<?, ?> map) {
      @SuppressWarnings("unchecked")
      Map<String, Object> cast = (Map<String, Object>) map;
      payload = cast;
    } else {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "payload must be a JSON object");
    }

    // Sentinel for an in-transaction replay: a concurrent request with the same
    // (user, clientMutationId) may have committed after our early lookup above but before we
    // acquired the sole SQLite connection. Re-checking inside the transaction sees that commit and
    // lets us replay instead of dispatching again (which would hit DUPLICATE_*/FIND_ALREADY_EXISTS
    // and surface as a 409 rather than a replay). Allocated here so no throw happens after files
    // are written below.
    final StoredResult[] replayInside = new StoredResult[1];

    // For CREATE_FIND, CREATE_EDITION_FIND and ADD_EDITION_PHOTO: validate the photo shape, decode
    // and prepare the files OUTSIDE the DB transaction. Errors before this point write no files;
    // errors after do are cleaned up below.
    PhotoRepository.PhotoRecord preparedPhoto = null;
    String editionId = null;
    String flavourId = null;
    String editionType = null;
    String name = null;
    String source = null;
    String clientFoundAt = null;
    String placeText = null;
    String placeCountry = null;
    if ("CREATE_FIND".equals(type)) {
      Object photoValue = body.get("photo");
      if (!(photoValue instanceof Map<?, ?>)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "photo is required for CREATE_FIND");
      }
      @SuppressWarnings("unchecked")
      Map<String, Object> photo = (Map<String, Object>) photoValue;
      String fullBase64 = requireNonEmptyString(photo, "fullBase64");
      String previewBase64 = requireNonEmptyString(photo, "previewBase64");

      byte[] fullBytes = decodePhoto(fullBase64);
      byte[] previewBytes = decodePhoto(previewBase64);

      editionId = JsonBody.strictString(payload, "editionId");
      if (editionId == null || editionId.isBlank()) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
      }
      clientFoundAt = JsonBody.strictString(payload, "clientFoundAt");
      placeText = JsonBody.strictString(payload, "placeText");
      placeCountry = JsonBody.strictString(payload, "placeCountry");

      preparedPhoto =
          photoService.prepareUploadBytes(editionId, fullBytes, previewBytes, user.id());
    } else if ("CREATE_EDITION_FIND".equals(type)) {
      Object photoValue = body.get("photo");
      if (!(photoValue instanceof Map<?, ?>)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST,
            "VALIDATION_ERROR",
            "photo is required for CREATE_EDITION_FIND");
      }
      @SuppressWarnings("unchecked")
      Map<String, Object> photo = (Map<String, Object>) photoValue;
      String fullBase64 = requireNonEmptyString(photo, "fullBase64");
      String previewBase64 = requireNonEmptyString(photo, "previewBase64");

      byte[] fullBytes = decodePhoto(fullBase64);
      byte[] previewBytes = decodePhoto(previewBase64);

      flavourId = JsonBody.strictString(payload, "flavourId");
      if (flavourId == null || flavourId.isBlank()) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "flavourId is required");
      }
      editionType = JsonBody.strictString(payload, "editionType");
      name = JsonBody.strictString(payload, "name");
      source = JsonBody.strictString(payload, "source");
      clientFoundAt = JsonBody.strictString(payload, "clientFoundAt");
      placeText = JsonBody.strictString(payload, "placeText");
      placeCountry = JsonBody.strictString(payload, "placeCountry");

      preparedPhoto =
          photoService.prepareUploadBytesForNewEdition(fullBytes, previewBytes, user.id());
    } else if ("ADD_EDITION_PHOTO".equals(type)) {
      Object photoValue = body.get("photo");
      if (!(photoValue instanceof Map<?, ?>)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "photo is required for ADD_EDITION_PHOTO");
      }
      @SuppressWarnings("unchecked")
      Map<String, Object> photo = (Map<String, Object>) photoValue;
      String fullBase64 = requireNonEmptyString(photo, "fullBase64");
      String previewBase64 = requireNonEmptyString(photo, "previewBase64");

      byte[] fullBytes = decodePhoto(fullBase64);
      byte[] previewBytes = decodePhoto(previewBase64);

      editionId = JsonBody.strictString(payload, "editionId");
      if (editionId == null || editionId.isBlank()) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
      }

      preparedPhoto =
          photoService.prepareUploadBytes(editionId, fullBytes, previewBytes, user.id());
    }

    final PhotoRepository.PhotoRecord finalPreparedPhoto = preparedPhoto;
    final String finalEditionId = editionId;
    final String finalFlavourId = flavourId;
    final String finalEditionType = editionType;
    final String finalName = name;
    final String finalSource = source;
    final String finalClientFoundAt = clientFoundAt;
    final String finalPlaceText = placeText;
    final String finalPlaceCountry = placeCountry;

    // Set to true only on the normal success path so the finally block keeps the files; every
    // other exit (replay, error, Error) discards them.
    boolean keepPreparedFiles = false;

    try {
      Map<String, Object> result =
          transactionTemplate.execute(status -> {
            // FIRST statement inside the transaction: re-check idempotency now that we hold
            // the connection. If a concurrent same-id request committed while we waited for
            // the pool, replay its stored result and dispatch nothing.
            Optional<String> racedStored =
                mutationRepository.findResultJson(user.id(), clientMutationId);
            if (racedStored.isPresent()) {
              replayInside[0] = parseStoredResult(racedStored.get());
              return null;
            }

            if (!"WISHLIST_ADD".equals(type) && !"WISHLIST_REMOVE".equals(type)) {
              feedService.beforeMutation();
            }

            Map<String, Object> applied =
                switch (type) {
                  case "CREATE_BRAND" -> createBrand(payload, user.id());
                  case "CREATE_FLAVOUR" -> createFlavour(payload, user.id());
                  case "CREATE_EDITION" -> createEdition(payload, user.id());
                  case "ATTACH_EAN" -> attachEan(payload, user.id());
                  case "REASSIGN_EAN" -> reassignEan(payload, user.id());
                  case "WISHLIST_ADD" ->
                      wishlistService.addWish(
                          user.id(), JsonBody.strictString(payload, "editionId"));
                  case "WISHLIST_REMOVE" ->
                      wishlistService.removeWish(
                          user.id(), JsonBody.strictString(payload, "editionId"));
                  case "CREATE_FIND" -> {
                    photoService.savePreparedPhoto(finalPreparedPhoto);
                    yield findService.createFind(
                        user,
                        finalEditionId,
                        finalPreparedPhoto.id(),
                        finalClientFoundAt,
                        finalPlaceText,
                        finalPlaceCountry);
                  }
                  case "CREATE_EDITION_FIND" -> {
                    Map<String, Object> edition =
                        catalogService.createEdition(
                            finalFlavourId, finalEditionType, finalName, finalSource, user.id());
                    String newEditionId = (String) edition.get("id");

                    // Build a copy of the prepared photo record with the new edition id.
                    PhotoRepository.PhotoRecord photoWithEdition =
                        new PhotoRepository.PhotoRecord(
                            finalPreparedPhoto.id(),
                            newEditionId,
                            finalPreparedPhoto.userId(),
                            finalPreparedPhoto.fileKey(),
                            finalPreparedPhoto.previewKey(),
                            finalPreparedPhoto.bytes(),
                            finalPreparedPhoto.previewBytes(),
                            finalPreparedPhoto.width(),
                            finalPreparedPhoto.height(),
                            finalPreparedPhoto.isTitle(),
                            finalPreparedPhoto.createdAt(),
                            finalPreparedPhoto.deletedAt());

                    photoService.savePreparedPhoto(photoWithEdition);

                    Map<String, Object> find =
                        findService.createFind(
                            user,
                            newEditionId,
                            photoWithEdition.id(),
                            finalClientFoundAt,
                            finalPlaceText,
                            finalPlaceCountry);

                    Map<String, Object> combined = new LinkedHashMap<>(edition);
                    combined.put("find", find);
                    yield combined;
                  }
                  case "ADD_EDITION_PHOTO" -> {
                    // Re-validate inside the transaction: the edition may have been deleted or
                    // merged after prepareUploadBytes validated it outside the transaction. The
                    // throw rolls back and the finally block discards the prepared files.
                    catalogService.assertActiveEditionForPhoto(finalPreparedPhoto.editionId());
                    photoService.savePreparedPhoto(finalPreparedPhoto);
                    Map<String, Object> photoResult = new LinkedHashMap<>();
                    photoResult.put("id", finalPreparedPhoto.id());
                    photoResult.put("editionId", finalPreparedPhoto.editionId());
                    photoResult.put("userId", finalPreparedPhoto.userId());
                    photoResult.put("createdAt", Timestamps.format(finalPreparedPhoto.createdAt()));
                    yield photoResult;
                  }
                  default ->
                      throw new ApiException(
                          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Unsupported mutation type");
                };

            if (!"WISHLIST_ADD".equals(type) && !"WISHLIST_REMOVE".equals(type)) {
              achievementService.evaluateAfterMutation();
              feedService.afterMutation();
            }
            mutationRepository.insertResult(
                user.id(), clientMutationId, writeResult(type, applied), clock.instant());
            return applied;
          });

      if (replayInside[0] == null) {
        keepPreparedFiles = true;
        return response("applied", clientMutationId, type, result);
      }

      // We prepared photo files before the transaction but must not dispatch: replay the stored
      // result. The finally block discards the prepared files (keepPreparedFiles stays false).
      StoredResult raced = replayInside[0];
      // Legacy rows store the raw result without a type wrapper: replay them using the request
      // type instead of rejecting. Only an explicit different stored type is a mismatch.
      if (raced.type() != null && !type.equals(raced.type())) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST,
            "VALIDATION_ERROR",
            "clientMutationId was used for a different mutation type");
      }
      return response(
          "replayed", clientMutationId, raced.type() != null ? raced.type() : type, raced.result());
    } catch (RuntimeException e) {
      // Concurrent duplicate race: another request inserted the same clientMutationId. Replay its
      // stored result if present; otherwise rethrow. The finally block discards the prepared files
      // on every exit path (keepPreparedFiles stays false here).
      if (e instanceof DataIntegrityViolationException) {
        Optional<String> raced = mutationRepository.findResultJson(user.id(), clientMutationId);
        if (raced.isPresent()) {
          StoredResult racedResult = parseStoredResult(raced.get());
          // Legacy rows store the raw result without a type wrapper: replay them using the request
          // type instead of rejecting. Only an explicit different stored type is a mismatch.
          if (racedResult.type() != null && !type.equals(racedResult.type())) {
            throw new ApiException(
                HttpStatus.BAD_REQUEST,
                "VALIDATION_ERROR",
                "clientMutationId was used for a different mutation type");
          }
          return response(
              "replayed",
              clientMutationId,
              racedResult.type() != null ? racedResult.type() : type,
              racedResult.result());
        }
      }

      throw e;
    } finally {
      // Clean up any files written for this mutation on every non-success exit (including Error):
      // the transaction rolled back the photo row, so we use the record's keys directly (no DB
      // lookup). On the normal success path keepPreparedFiles is true and the files stay.
      if (!keepPreparedFiles && finalPreparedPhoto != null) {
        photoService.discardUploadedFiles(finalPreparedPhoto);
      }
    }
  }

  private String validateClientMutationId(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "clientMutationId is required");
    }
    if (raw.length() > 200) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "clientMutationId must be at most 200 characters");
    }
    return raw;
  }

  private Map<String, Object> createBrand(Map<String, Object> payload, String userId) {
    String name = JsonBody.strictString(payload, "name");
    String source = JsonBody.strictString(payload, "source");
    return catalogService.createBrand(name, source, userId);
  }

  private Map<String, Object> createFlavour(Map<String, Object> payload, String userId) {
    String brandId = JsonBody.strictString(payload, "brandId");
    String name = JsonBody.strictString(payload, "name");
    String source = JsonBody.strictString(payload, "source");
    return catalogService.createFlavour(brandId, name, source, userId);
  }

  private Map<String, Object> createEdition(Map<String, Object> payload, String userId) {
    String flavourId = JsonBody.strictString(payload, "flavourId");
    String editionType = JsonBody.strictString(payload, "editionType");
    String name = JsonBody.strictString(payload, "name");
    String source = JsonBody.strictString(payload, "source");
    return catalogService.createEdition(flavourId, editionType, name, source, userId);
  }

  private Map<String, Object> attachEan(Map<String, Object> payload, String userId) {
    String code = JsonBody.strictString(payload, "code");
    String flavourId = JsonBody.strictString(payload, "flavourId");
    String editionId = JsonBody.strictString(payload, "editionId");
    String source = JsonBody.strictString(payload, "source");
    return catalogService.createEan(code, flavourId, editionId, source, userId);
  }

  private Map<String, Object> reassignEan(Map<String, Object> payload, String userId) {
    String code = JsonBody.strictString(payload, "code");
    String flavourId = JsonBody.strictString(payload, "flavourId");
    String editionId = JsonBody.strictString(payload, "editionId");
    String source = JsonBody.strictString(payload, "source");
    return catalogService.reassignEan(code, flavourId, editionId, source, userId);
  }

  private String requireNonEmptyString(Map<String, Object> map, String key) {
    String value = JsonBody.strictString(map, key);
    if (value == null || value.isEmpty()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Field " + key + " must be a non-empty string");
    }
    return value;
  }

  private byte[] decodePhoto(String base64) {
    if (base64.length() > MAX_PHOTO_BASE64_LENGTH) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_TOO_LARGE",
          "The photo is too large. Please choose a smaller photo.");
    }
    try {
      return Base64.getDecoder().decode(base64);
    } catch (IllegalArgumentException e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid base64 photo");
    }
  }

  /** Stored result wrapper: the mutation type and its serialized result. */
  private record StoredResult(String type, Object result) {}

  private StoredResult parseStoredResult(String resultJson) {
    try {
      Map<String, Object> wrapper =
          objectConverter.getJsonMapper().readValue(resultJson, Map.class);
      String storedType = null;
      Object result = null;
      if (wrapper.containsKey("type") && wrapper.get("type") instanceof String t) {
        storedType = t;
        result = wrapper.get("result");
      } else {
        // Legacy raw result without wrapper: use the request type as fallback.
        result = wrapper;
      }
      return new StoredResult(storedType, result);
    } catch (Exception e) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Stored mutation result is corrupt");
    }
  }

  private String writeResult(String type, Map<String, Object> result) {
    try {
      Map<String, Object> wrapper = new LinkedHashMap<>();
      wrapper.put("type", type);
      wrapper.put("result", result);
      return objectConverter.getJsonMapper().writeValueAsString(wrapper);
    } catch (Exception e) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          "INTERNAL_ERROR",
          "Could not serialize mutation result");
    }
  }

  private Map<String, Object> response(
      String status, String clientMutationId, String type, Object result) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("status", status);
    map.put("clientMutationId", clientMutationId);
    map.put("type", type);
    map.put("result", result);
    return map;
  }
}
