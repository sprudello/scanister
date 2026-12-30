package ch.sprudello.scanister.collection;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Scan-related settings (E1-S7): effective-time clamping window. */
@ConfigurationProperties(prefix = "scanister.scan")
public class ScanProperties {

  private int maxBackdateDays = 30;

  public int getMaxBackdateDays() {
    return maxBackdateDays;
  }

  public void setMaxBackdateDays(int maxBackdateDays) {
    if (maxBackdateDays < 0) {
      throw new IllegalArgumentException("scanister.scan.max-backdate-days must be >= 0");
    }
    this.maxBackdateDays = maxBackdateDays;
  }
}
