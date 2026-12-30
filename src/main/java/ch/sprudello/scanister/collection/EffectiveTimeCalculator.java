package ch.sprudello.scanister.collection;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Component;

/**
 * Clamps a client-reported find time against the server receive time so wrong phone clocks cannot
 * distort discovery order: {@code effective_found_at = clamp(client_found_at, received_at -
 * maxBackdateDays days, received_at)} (inclusive bounds). A missing client time defaults to the
 * receive time.
 */
@Component
public class EffectiveTimeCalculator {

  private final Clock clock;
  private final ScanProperties props;

  public EffectiveTimeCalculator(Clock clock, ScanProperties props) {
    this.clock = clock;
    this.props = props;
  }

  /** Returns the effective find time for {@code clientFoundAt} received at {@code receivedAt}. */
  public Instant effectiveFoundAt(Instant clientFoundAt, Instant receivedAt) {
    if (clientFoundAt == null) {
      return receivedAt;
    }
    Instant lower = receivedAt.minus(props.getMaxBackdateDays(), ChronoUnit.DAYS);
    if (clientFoundAt.isBefore(lower)) {
      return lower;
    }
    if (clientFoundAt.isAfter(receivedAt)) {
      return receivedAt;
    }
    return clientFoundAt;
  }
}
