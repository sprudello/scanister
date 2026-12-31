package ch.sprudello.scanister.achievement.rules;

import java.time.Instant;
import java.time.ZoneId;
import java.util.List;

public final class RuleContext {

  private final GroupSnapshot snapshot;
  private final String userId;
  private final Instant now;
  private final ZoneId zone;

  public RuleContext(GroupSnapshot snapshot, String userId, Instant now, ZoneId zone) {
    this.snapshot = snapshot;
    this.userId = userId;
    this.now = now;
    this.zone = zone;
  }

  public GroupSnapshot snapshot() {
    return snapshot;
  }

  public String userId() {
    return userId;
  }

  public Instant now() {
    return now;
  }

  public ZoneId zone() {
    return zone;
  }

  public List<GroupSnapshot.FindRow> userFinds() {
    return snapshot.findsOf(userId);
  }
}
