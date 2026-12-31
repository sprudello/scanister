package ch.sprudello.scanister.feed;

import java.time.Instant;

public record FeedEvent(
    String id,
    String type,
    String actorUserId,
    String actorName,
    String editionId,
    String editionName,
    String metaJson,
    Instant createdAt) {}
