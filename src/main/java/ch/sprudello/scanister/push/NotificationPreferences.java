package ch.sprudello.scanister.push;

/** Per-category push notification opt-ins. All categories default to off. */
public record NotificationPreferences(
    boolean discoveries, boolean finds, boolean achievements, boolean ranking) {

  public static NotificationPreferences defaults() {
    return new NotificationPreferences(false, false, false, false);
  }

  public boolean anyEnabled() {
    return discoveries || finds || achievements || ranking;
  }
}
