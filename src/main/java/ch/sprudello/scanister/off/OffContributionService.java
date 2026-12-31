package ch.sprudello.scanister.off;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.catalog.BrandRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.catalog.EanRepository;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.catalog.FlavourRepository;
import ch.sprudello.scanister.photos.PhotoProperties;
import ch.sprudello.scanister.photos.PhotoRepository;
import ch.sprudello.scanister.photos.PhotoService;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import javax.imageio.ImageIO;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Opt-in Open Food Facts contributions (ADR-016): whitelisted, create-only, never overwriting. */
@Service
public class OffContributionService {

  public record Status(boolean enabled, boolean eligible, String reason) {}

  public record ContributionRequest(String size, boolean includePhoto, String photoId) {}

  public record ContributionResult(String status, String message) {}

  private final OffProperties properties;
  private final OffContributionClient client;
  private final OffAppUuidService appUuidService;
  private final EditionRepository editionRepository;
  private final FlavourRepository flavourRepository;
  private final BrandRepository brandRepository;
  private final EanRepository eanRepository;
  private final PhotoRepository photoRepository;
  private final PhotoService photoService;
  private final CanonicalResolver canonicalResolver;
  private final PhotoProperties photoProperties;

  /**
   * Fixed striped locks serialising preflight+create+image per EAN. Stripes are never removed, so a
   * lock can never be dropped while another thread is waiting on it.
   */
  private static final int LOCK_STRIPES = 64;

  private final Object[] eanStripes = new Object[LOCK_STRIPES];

  public OffContributionService(
      OffProperties properties,
      OffContributionClient client,
      OffAppUuidService appUuidService,
      EditionRepository editionRepository,
      FlavourRepository flavourRepository,
      BrandRepository brandRepository,
      EanRepository eanRepository,
      PhotoRepository photoRepository,
      PhotoService photoService,
      CanonicalResolver canonicalResolver,
      PhotoProperties photoProperties) {
    this.properties = properties;
    this.client = client;
    this.appUuidService = appUuidService;
    this.editionRepository = editionRepository;
    this.flavourRepository = flavourRepository;
    this.brandRepository = brandRepository;
    this.eanRepository = eanRepository;
    this.photoRepository = photoRepository;
    this.photoService = photoService;
    this.canonicalResolver = canonicalResolver;
    this.photoProperties = photoProperties;
    for (int i = 0; i < LOCK_STRIPES; i++) {
      eanStripes[i] = new Object();
    }
  }

  /** Validates that the edition and its flavour/brand ancestors are active (no external call). */
  public EditionRepository.EditionRecord validateEdition(String editionId) {
    EditionRepository.EditionRecord edition = requireActiveEdition(editionId);
    requireActiveAncestors(edition);
    return edition;
  }

  public Status status(String editionId) {
    if (!properties.isEnabled()) {
      return new Status(false, false, "disabled");
    }
    EditionRepository.EditionRecord edition = validateEdition(editionId);
    Optional<String> ean = resolveEan(edition);
    if (ean.isEmpty()) {
      return new Status(true, false, "no-ean");
    }
    return switch (client.preflight(ean.get())) {
      case EXISTS -> new Status(true, false, "already-exists");
      case ABSENT -> new Status(true, true, "ok");
      case UNAVAILABLE ->
          throw new ApiException(
              HttpStatus.BAD_GATEWAY, "OFF_UNAVAILABLE", "Open Food Facts is unavailable");
    };
  }

  public ContributionResult contribute(
      String editionId, AuthUser user, ContributionRequest request) {
    return contribute(editionId, user, request, null);
  }

  /**
   * Contributes with an already-prepared photo (validated and re-encoded before quota charging).
   * When {@code preparedJpeg} is {@code null} and a photo was requested, the photo is loaded and
   * re-encoded here instead.
   */
  public ContributionResult contribute(
      String editionId, AuthUser user, ContributionRequest request, byte[] preparedJpeg) {
    if (!properties.isEnabled()) {
      return new ContributionResult("disabled", "Contributions are disabled.");
    }
    EditionRepository.EditionRecord edition = validateEdition(editionId);
    Optional<String> ean = resolveEan(edition);
    if (ean.isEmpty()) {
      return new ContributionResult("failed", "This edition has no barcode to contribute.");
    }
    // Serialise the whole preflight+create+image sequence per EAN so two
    // concurrent Scanister requests cannot both create the same product; the
    // second re-preflights after acquiring the lock and sees it exists.
    synchronized (eanStripes[Math.floorMod(ean.get().hashCode(), LOCK_STRIPES)]) {
      return switch (client.preflight(ean.get())) {
        case EXISTS ->
            new ContributionResult(
                "already-exists", "This product already exists in Open Food Facts.");
        case UNAVAILABLE ->
            new ContributionResult(
                "failed", "Open Food Facts is unavailable. Please try again later.");
        case ABSENT -> create(edition, user, request, ean.get(), preparedJpeg);
      };
    }
  }

  /**
   * Validates photo ownership/cluster and re-encodes the stored photo before any quota is charged
   * or any OFF request is made. Throws {@link ApiException} on ownership, cluster, missing-photo or
   * unusable-photo errors.
   */
  public byte[] preparePhoto(String editionId, AuthUser user, String photoId) {
    EditionRepository.EditionRecord edition = validateEdition(editionId);
    byte[] jpeg = loadAndReencodePhoto(edition, user, photoId);
    if (jpeg == null) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID", "The selected photo could not be prepared.");
    }
    return jpeg;
  }

  private ContributionResult create(
      EditionRepository.EditionRecord edition,
      AuthUser user,
      ContributionRequest request,
      String ean,
      byte[] preparedJpeg) {
    FlavourRepository.FlavourRecord flavour =
        flavourRepository.findById(edition.flavourId()).orElse(null);
    if (flavour == null || flavour.deletedAt() != null) {
      return new ContributionResult("failed", "This edition cannot be contributed right now.");
    }
    BrandRepository.BrandRecord brand = brandRepository.findById(flavour.brandId()).orElse(null);
    if (brand == null || brand.deletedAt() != null) {
      return new ContributionResult("failed", "This edition cannot be contributed right now.");
    }

    byte[] jpeg = preparedJpeg;
    if (request.includePhoto() && jpeg == null) {
      jpeg = loadAndReencodePhoto(edition, user, request.photoId());
      if (jpeg == null) {
        return new ContributionResult("failed", "The selected photo could not be prepared.");
      }
    }

    String appUuid = appUuidService.appUuidFor(user.id());
    OffContributionClient.WriteOutcome outcome =
        client.createProduct(ean, flavour.name(), brand.name(), request.size(), appUuid);
    if (outcome == OffContributionClient.WriteOutcome.ALREADY_EXISTS) {
      return new ContributionResult(
          "already-exists", "This product already exists in Open Food Facts.");
    }
    if (outcome != OffContributionClient.WriteOutcome.SENT) {
      return new ContributionResult(
          "failed", "The contribution could not be sent. Please try again later.");
    }
    if (jpeg != null) {
      OffContributionClient.WriteOutcome imageOutcome = client.uploadImage(ean, jpeg, appUuid);
      if (imageOutcome != OffContributionClient.WriteOutcome.SENT) {
        // The product was created but the photo was not; a retry reports
        // already-exists, so surface this distinctly.
        return new ContributionResult("failed", "Product added, photo could not be sent.");
      }
    }
    return new ContributionResult("sent", "Contribution sent to Open Food Facts.");
  }

  /** Validates photo ownership/cluster, loads stored bytes and re-encodes to metadata-free JPEG. */
  private byte[] loadAndReencodePhoto(
      EditionRepository.EditionRecord edition, AuthUser user, String photoId) {
    PhotoRepository.PhotoRecord photo =
        photoRepository.findById(photoId).orElseThrow(() -> notFoundPhoto());
    if (photo.deletedAt() != null) {
      throw notFoundPhoto();
    }
    if (!user.id().equals(photo.userId())) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "PHOTO_NOT_OWNED", "This photo is not yours.");
    }
    if (!canonicalResolver.clusterIds(edition.id()).contains(photo.editionId())) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_EDITION_MISMATCH",
          "This photo belongs to a different edition.");
    }
    byte[] stored;
    try {
      stored = photoService.loadBytes(photoId, false);
    } catch (ApiException e) {
      throw e;
    }
    return reencodeJpeg(stored);
  }

  private byte[] reencodeJpeg(byte[] stored) {
    try {
      BufferedImage source = ImageIO.read(new ByteArrayInputStream(stored));
      if (source == null
          || source.getWidth() > photoProperties.getMaxDimension()
          || source.getHeight() > photoProperties.getMaxDimension()) {
        return null;
      }
      BufferedImage rgb =
          new BufferedImage(source.getWidth(), source.getHeight(), BufferedImage.TYPE_INT_RGB);
      Graphics2D graphics = rgb.createGraphics();
      graphics.drawImage(source, 0, 0, null);
      graphics.dispose();
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      if (!ImageIO.write(rgb, "jpg", out)) {
        return null;
      }
      byte[] encoded = out.toByteArray();
      // Re-encoded JPEGs must not carry APP1 (EXIF/XMP) segments and must
      // stay within the photo size cap.
      if (encoded.length > photoProperties.getMaxBytes() || containsApp1(encoded)) {
        return null;
      }
      return encoded;
    } catch (IOException e) {
      return null;
    }
  }

  private static boolean containsApp1(byte[] bytes) {
    for (int i = 0; i + 1 < bytes.length; i++) {
      if ((bytes[i] & 0xFF) == 0xFF && (bytes[i + 1] & 0xFF) == 0xE1) {
        return true;
      }
    }
    return false;
  }

  /**
   * Deterministic EAN choice: the edition's own EANs first (code ASC), then EANs of the other
   * editions in its merge cluster (cluster order), then flavour-level EANs (code ASC). Duplicates
   * are removed preserving order.
   */
  private Optional<String> resolveEan(EditionRepository.EditionRecord edition) {
    LinkedHashSet<String> codes = new LinkedHashSet<>();
    for (EanRepository.EanRecord ean : eanRepository.findByEditionIds(List.of(edition.id()))) {
      codes.add(ean.code());
    }
    List<String> cluster = new ArrayList<>(canonicalResolver.clusterIds(edition.id()));
    cluster.remove(edition.id());
    if (!cluster.isEmpty()) {
      for (EanRepository.EanRecord ean : eanRepository.findByEditionIds(cluster)) {
        codes.add(ean.code());
      }
    }
    for (EanRepository.EanRecord ean :
        eanRepository.findByFlavourIds(List.of(edition.flavourId()))) {
      codes.add(ean.code());
    }
    return codes.stream().findFirst();
  }

  private EditionRepository.EditionRecord requireActiveEdition(String editionId) {
    EditionRepository.EditionRecord edition =
        editionRepository.findById(editionId).orElseThrow(() -> notFoundEdition());
    // Merged-away editions are aliases, not active editions.
    if (edition.deletedAt() != null || edition.mergedIntoId() != null) {
      throw notFoundEdition();
    }
    return edition;
  }

  private void requireActiveAncestors(EditionRepository.EditionRecord edition) {
    FlavourRepository.FlavourRecord flavour =
        flavourRepository.findById(edition.flavourId()).orElseThrow(() -> notFoundEdition());
    if (flavour.deletedAt() != null) {
      throw notFoundEdition();
    }
    BrandRepository.BrandRecord brand =
        brandRepository.findById(flavour.brandId()).orElseThrow(() -> notFoundEdition());
    if (brand.deletedAt() != null) {
      throw notFoundEdition();
    }
  }

  private static ApiException notFoundEdition() {
    return new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found");
  }

  private static ApiException notFoundPhoto() {
    return new ApiException(HttpStatus.NOT_FOUND, "PHOTO_NOT_FOUND", "Photo not found");
  }
}
