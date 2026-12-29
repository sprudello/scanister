package ch.sprudello.scanister.auth;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

public final class Timestamps {

  private static final DateTimeFormatter FORMATTER =
      DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

  private Timestamps() {}

  public static String format(Instant instant) {
    return FORMATTER.format(instant);
  }

  public static Instant parse(String value) {
    return DateTimeFormatter.ISO_INSTANT.parse(value, Instant::from);
  }
}
