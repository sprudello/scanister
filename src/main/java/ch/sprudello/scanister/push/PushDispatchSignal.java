package ch.sprudello.scanister.push;

import org.springframework.stereotype.Component;

/**
 * Thread-local flag set when a mutation wired through {@code FeedService.beforeMutation} / {@code
 * afterMutation} commits. The {@link PushDispatchFilter} consumes it after the request (and its
 * transaction) has completed, so dispatch never runs inside a transaction or while the single
 * pooled connection is still bound.
 */
@Component
public class PushDispatchSignal {

  private final ThreadLocal<Boolean> pending = new ThreadLocal<>();

  public void markPending() {
    pending.set(Boolean.TRUE);
  }

  public boolean consumeAndClear() {
    boolean wasPending = Boolean.TRUE.equals(pending.get());
    pending.remove();
    return wasPending;
  }

  public void clear() {
    pending.remove();
  }
}
