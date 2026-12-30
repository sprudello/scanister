package ch.sprudello.scanister.collection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;

/**
 * Unit tests for {@link EffectiveTimeCalculator} and {@link ScanProperties} binding (E2-S4).
 *
 * <p>No Spring context is started; a plain {@link ScanProperties} instance is used directly. The
 * calculator is a pure function of its arguments (no clock dependency), so the passed {@code
 * receivedAt} drives all clamping. Property binding is verified via {@link Binder} over a {@link
 * MockEnvironment}, including environment-variable placeholder resolution from the real {@code
 * application.yml}.
 */
class EffectiveTimeCalculatorTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");

  private ScanProperties props;
  private EffectiveTimeCalculator calculator;

  @BeforeEach
  void setUp() {
    props = new ScanProperties();
    calculator = new EffectiveTimeCalculator(props);
  }

  // --- Missing / null clientFoundAt ---

  @Test
  void nullClientFoundAtDefaultsToReceivedAt() {
    Instant result = calculator.effectiveFoundAt(null, START);
    assertThat(result).isEqualTo(START);
  }

  // --- Future clock clamped to receivedAt ---

  @Test
  void futureByOneSecondClampedToReceivedAt() {
    Instant clientFuture = START.plus(Duration.ofSeconds(1));
    assertThat(calculator.effectiveFoundAt(clientFuture, START)).isEqualTo(START);
  }

  @Test
  void futureByFiveMinutesClampedToReceivedAt() {
    Instant clientFuture = START.plus(Duration.ofMinutes(5));
    assertThat(calculator.effectiveFoundAt(clientFuture, START)).isEqualTo(START);
  }

  @Test
  void futureByThreeHoursClampedToReceivedAt() {
    Instant clientFuture = START.plus(Duration.ofHours(3));
    assertThat(calculator.effectiveFoundAt(clientFuture, START)).isEqualTo(START);
  }

  @Test
  void futureByFiveDaysClampedToReceivedAt() {
    Instant clientFuture = START.plus(Duration.ofDays(5));
    assertThat(calculator.effectiveFoundAt(clientFuture, START)).isEqualTo(START);
  }

  // --- Past beyond max backdate clamped to lower bound ---

  @Test
  void pastBeyondMaxBackdateClampedToLowerBound() {
    // Default max is 30 days; 45 days earlier exceeds it.
    Instant clientPast = START.minus(Duration.ofDays(45));
    Instant expected = START.minus(Duration.ofDays(30));
    assertThat(calculator.effectiveFoundAt(clientPast, START)).isEqualTo(expected);
  }

  // --- Exact boundary values (inclusive) ---

  @Test
  void exactLowerBoundaryAcceptedInclusively() {
    // Exactly receivedAt - 30 days is accepted as-is.
    Instant exactlyLower = START.minus(Duration.ofDays(30));
    assertThat(calculator.effectiveFoundAt(exactlyLower, START)).isEqualTo(exactlyLower);
  }

  @Test
  void exactReceivedAtUpperBoundaryAcceptedInclusively() {
    // Exactly receivedAt is accepted as-is.
    assertThat(calculator.effectiveFoundAt(START, START)).isEqualTo(START);
  }

  // --- Inside range: clientFoundAt returned unchanged ---

  @Test
  void tenDaysEarlierReturnedUnchanged() {
    Instant inside = START.minus(Duration.ofDays(10));
    assertThat(calculator.effectiveFoundAt(inside, START)).isEqualTo(inside);
  }

  @Test
  void oneSecondBeforeReceivedAtReturnedUnchanged() {
    Instant justBefore = START.minus(Duration.ofSeconds(1));
    assertThat(calculator.effectiveFoundAt(justBefore, START)).isEqualTo(justBefore);
  }

  // --- Configurable maxBackdateDays ---

  @Test
  void configurableMaxBackdateDaysSevenClampsCorrectly() {
    props.setMaxBackdateDays(7);

    // Verify the setter/getter round-trip.
    assertThat(props.getMaxBackdateDays()).isEqualTo(7);

    Instant receivedAt = START;
    Instant lowerBound = receivedAt.minus(Duration.ofDays(7));

    // 8 days earlier exceeds the 7-day window -> clamped to lower bound.
    Instant eightDaysEarlier = receivedAt.minus(Duration.ofDays(8));
    assertThat(calculator.effectiveFoundAt(eightDaysEarlier, receivedAt)).isEqualTo(lowerBound);

    // Exactly -7 days is accepted (inclusive lower bound).
    assertThat(calculator.effectiveFoundAt(lowerBound, receivedAt)).isEqualTo(lowerBound);

    // 6 days earlier is inside the window -> returned unchanged.
    Instant sixDaysEarlier = receivedAt.minus(Duration.ofDays(6));
    assertThat(calculator.effectiveFoundAt(sixDaysEarlier, receivedAt)).isEqualTo(sixDaysEarlier);
  }

  @Test
  void defaultMaxBackdateDaysIsThirty() {
    assertThat(props.getMaxBackdateDays()).isEqualTo(30);
  }

  // --- Negative maxBackdateDays rejected at binding/startup ---

  @Test
  void negativeMaxBackdateDaysRejectedBySetter() {
    assertThatThrownBy(() -> props.setMaxBackdateDays(-1))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("scanister.scan.max-backdate-days must be >= 0");
  }

  @Test
  void zeroMaxBackdateDaysClampsAnyEarlierTimeToReceivedAt() {
    props.setMaxBackdateDays(0);

    // With a zero-day window the lower bound equals receivedAt, so any earlier client time is
    // clamped to receivedAt; exactly receivedAt is still accepted (inclusive bounds).
    Instant oneHourEarlier = START.minus(Duration.ofHours(1));
    assertThat(calculator.effectiveFoundAt(oneHourEarlier, START)).isEqualTo(START);

    Instant futureClientTime = START.plus(Duration.ofHours(2));
    assertThat(calculator.effectiveFoundAt(futureClientTime, START)).isEqualTo(START);

    assertThat(calculator.effectiveFoundAt(START, START)).isEqualTo(START);
  }

  // --- Property binding via Binder over MockEnvironment ---

  @Test
  void binderBindsMaxBackdateDaysFromPropertySource() {
    MockEnvironment env = new MockEnvironment();
    env.setProperty("scanister.scan.max-backdate-days", "7");

    ScanProperties bound = Binder.get(env).bindOrCreate("scanister.scan", ScanProperties.class);

    assertThat(bound.getMaxBackdateDays()).isEqualTo(7);
  }

  @Test
  void binderDefaultsToThirtyWhenPropertyAbsent() {
    MockEnvironment env = new MockEnvironment();

    ScanProperties bound = Binder.get(env).bindOrCreate("scanister.scan", ScanProperties.class);

    assertThat(bound.getMaxBackdateDays()).isEqualTo(30);
  }

  // --- Environment-variable placeholder resolution from application.yml ---

  @Test
  void binderResolvesScanMaxBackdateDaysEnvPlaceholderFromApplicationYml() throws Exception {
    MockEnvironment env = new MockEnvironment();
    for (PropertySource<?> source :
        new YamlPropertySourceLoader()
            .load("application", new ClassPathResource("application.yml"))) {
      env.getPropertySources().addLast(source);
    }
    env.setProperty("SCAN_MAX_BACKDATE_DAYS", "7");

    ScanProperties bound = Binder.get(env).bindOrCreate("scanister.scan", ScanProperties.class);

    assertThat(bound.getMaxBackdateDays()).isEqualTo(7);
  }

  @Test
  void binderUsesYamlDefaultWhenEnvPlaceholderAbsent() throws Exception {
    MockEnvironment env = new MockEnvironment();
    for (PropertySource<?> source :
        new YamlPropertySourceLoader()
            .load("application", new ClassPathResource("application.yml"))) {
      env.getPropertySources().addLast(source);
    }

    ScanProperties bound = Binder.get(env).bindOrCreate("scanister.scan", ScanProperties.class);

    assertThat(bound.getMaxBackdateDays()).isEqualTo(30);
  }

  // --- Clock independence: calculator uses the passed receivedAt, not its own clock ---

  @Test
  void calculatorUsesPassedReceivedAtNotInternalClock() {
    // The calculator holds no clock; it clamps purely against the passed receivedAt.
    Instant laterReceived = START.plus(Duration.ofHours(24));
    Instant clientTime = laterReceived.minus(Duration.ofDays(15));

    // 15 days before laterReceived is within the 30-day window -> returned unchanged.
    assertThat(calculator.effectiveFoundAt(clientTime, laterReceived)).isEqualTo(clientTime);

    // A time 45 days before laterReceived exceeds the 30-day window -> clamped.
    Instant tooOld = laterReceived.minus(Duration.ofDays(45));
    Instant expectedLower = laterReceived.minus(Duration.ofDays(30));
    assertThat(calculator.effectiveFoundAt(tooOld, laterReceived)).isEqualTo(expectedLower);
  }

  // --- Invariant: lower bound <= effective <= receivedAt for non-negative maxBackdateDays ---

  @Test
  void invariantLowerBoundToReceivedAtHoldsForNonNegativeMaxBackdateDays() {
    props.setMaxBackdateDays(0);
    assertInvariant(START, START.minus(Duration.ofDays(100)), START.plus(Duration.ofDays(100)));

    props.setMaxBackdateDays(7);
    assertInvariant(START, START.minus(Duration.ofDays(100)), START.plus(Duration.ofDays(100)));

    props.setMaxBackdateDays(365);
    assertInvariant(START, START.minus(Duration.ofDays(1000)), START.plus(Duration.ofDays(1000)));
  }

  private void assertInvariant(Instant receivedAt, Instant... clientTimes) {
    Instant lower = receivedAt.minus(props.getMaxBackdateDays(), ChronoUnit.DAYS);
    for (Instant clientFoundAt : clientTimes) {
      Instant effective = calculator.effectiveFoundAt(clientFoundAt, receivedAt);
      assertThat(effective).isBetween(lower, receivedAt);
    }
  }
}
