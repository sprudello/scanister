package ch.sprudello.scanister.photos;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Photo upload limits and storage location (ADR-008). */
@ConfigurationProperties(prefix = "scanister.photos")
public class PhotoProperties {

  private long maxBytes = 307200L;
  private long previewMaxBytes = 30720L;
  private int maxDimension = 2048;
  private int minDimension = 64;
  private String dir = "/data/photos";

  public long getMaxBytes() {
    return maxBytes;
  }

  public void setMaxBytes(long maxBytes) {
    this.maxBytes = maxBytes;
  }

  public long getPreviewMaxBytes() {
    return previewMaxBytes;
  }

  public void setPreviewMaxBytes(long previewMaxBytes) {
    this.previewMaxBytes = previewMaxBytes;
  }

  public int getMaxDimension() {
    return maxDimension;
  }

  public void setMaxDimension(int maxDimension) {
    this.maxDimension = maxDimension;
  }

  public int getMinDimension() {
    return minDimension;
  }

  public void setMinDimension(int minDimension) {
    this.minDimension = minDimension;
  }

  public String getDir() {
    return dir;
  }

  public void setDir(String dir) {
    this.dir = dir;
  }
}
