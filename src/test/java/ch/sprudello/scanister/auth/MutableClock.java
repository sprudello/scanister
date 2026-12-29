package ch.sprudello.scanister.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

/** Test clock with a settable instant so time-dependent behavior is deterministic. */
public class MutableClock extends Clock {

  private Instant instant;

  public MutableClock(Instant start) {
    this.instant = start;
  }

  public synchronized void advance(Duration duration) {
    instant = instant.plus(duration);
  }

  public synchronized void set(Instant newInstant) {
    instant = newInstant;
  }

  @Override
  public synchronized Instant instant() {
    return instant;
  }

  @Override
  public ZoneId getZone() {
    return ZoneId.of("UTC");
  }

  @Override
  public Clock withZone(ZoneId zone) {
    return this;
  }
}
