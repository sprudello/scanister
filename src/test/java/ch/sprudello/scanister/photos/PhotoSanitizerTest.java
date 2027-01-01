package ch.sprudello.scanister.photos;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.sprudello.scanister.auth.ApiException;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Random;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.junit.jupiter.api.Test;

/** Unit tests for the PhotoSanitizer output size cap and quality step-down. */
class PhotoSanitizerTest {

  private static final long MAX_BYTES = 307200L;

  private final PhotoProperties props = new PhotoProperties();
  private final PhotoSanitizer sanitizer = new PhotoSanitizer(props);

  @Test
  void noiseWhoseReencodeCannotFitAtMinimumQualityIsTooLarge() throws IOException {
    // 2048x2048 noise: encode the input at a low quality until it fits the input cap, then the
    // sanitizer's re-encode (quality 0.85 down to 0.40) must still exceed the cap.
    BufferedImage noise = noiseImage(2048, 2048, 42L);
    byte[] input = null;
    for (double quality = 0.40; quality >= 0.01; quality -= 0.01) {
      byte[] candidate = encodeAtQuality(noise, quality);
      if (candidate.length <= MAX_BYTES) {
        input = candidate;
        break;
      }
    }
    assertThat(input).isNotNull();
    // Precondition measured with the same writer settings the sanitizer uses: even at the
    // minimum quality the re-encode does not fit.
    assertThat(encodeAtQuality(noise, 0.40).length).isGreaterThan((int) MAX_BYTES);
    byte[] fittingInput = input;

    assertThatThrownBy(() -> sanitizer.sanitize(fittingInput, false))
        .isInstanceOf(ApiException.class)
        .satisfies(e -> {
          ApiException api = (ApiException) e;
          assertThat(api.getCode()).isEqualTo("PHOTO_TOO_LARGE");
          assertThat(api.getMessage())
              .isEqualTo("The photo is too large. Please choose a smaller photo.");
        });
  }

  @Test
  void noiseThatFitsOnlyAfterQualityStepDownSucceedsWithinCap() throws IOException {
    // Find a noise size whose re-encode exceeds the cap at quality 0.85 but fits at 0.40, then
    // check the sanitizer steps down and succeeds within the cap.
    int[] sizes = {1024, 900, 800, 700, 600, 512};
    BufferedImage chosen = null;
    byte[] chosenInput = null;
    StringBuilder measured = new StringBuilder();
    for (int size : sizes) {
      BufferedImage noise = noiseImage(size, size, 1000L + size);
      int at85 = encodeAtQuality(noise, 0.85).length;
      int at40 = encodeAtQuality(noise, 0.40).length;
      measured
          .append(size)
          .append("x")
          .append(size)
          .append(": q0.85=")
          .append(at85)
          .append(" q0.40=")
          .append(at40)
          .append("; ");
      if (at85 > MAX_BYTES && at40 <= MAX_BYTES) {
        chosen = noise;
        // Input encoded at low quality so it fits the input cap.
        for (double quality = 0.40; quality >= 0.01; quality -= 0.01) {
          byte[] candidate = encodeAtQuality(noise, quality);
          if (candidate.length <= MAX_BYTES) {
            chosenInput = candidate;
            break;
          }
        }
        break;
      }
    }
    assertThat(chosenInput)
        .as("expected a noise size fitting only after step-down; measured: %s", measured)
        .isNotNull();

    PhotoSanitizer.SanitizedImage result = sanitizer.sanitize(chosenInput, false);
    assertThat(result.jpeg().length).isBetween(1, (int) MAX_BYTES);
    assertThat(result.width()).isEqualTo(chosen.getWidth());
    assertThat(result.height()).isEqualTo(chosen.getHeight());
  }

  @Test
  void textBytesRejectedAsInvalidType() {
    assertThatThrownBy(() -> sanitizer.sanitize("not an image".getBytes(), false))
        .isInstanceOf(ApiException.class)
        .satisfies(e -> {
          ApiException api = (ApiException) e;
          assertThat(api.getCode()).isEqualTo("PHOTO_INVALID_TYPE");
          assertThat(api.getMessage())
              .isEqualTo(
                  "This photo format is not supported. Please choose a JPG, PNG or WebP photo.");
        });
  }

  private static BufferedImage noiseImage(int width, int height, long seed) {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    Random random = new Random(seed);
    for (int y = 0; y < height; y++) {
      for (int x = 0; x < width; x++) {
        image.setRGB(x, y, random.nextInt());
      }
    }
    return image;
  }

  /** Encodes with the JDK JPEG writer using explicit quality, like PhotoSanitizer does. */
  private static byte[] encodeAtQuality(BufferedImage image, double quality) throws IOException {
    Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
    assertThat(writers.hasNext()).isTrue();
    ImageWriter writer = writers.next();
    try {
      ImageWriteParam param = writer.getDefaultWriteParam();
      param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
      param.setCompressionQuality((float) quality);
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      try (MemoryCacheImageOutputStream ios = new MemoryCacheImageOutputStream(out)) {
        writer.setOutput(ios);
        writer.write(null, new IIOImage(image, null, null), param);
      }
      return out.toByteArray();
    } finally {
      writer.dispose();
    }
  }
}
