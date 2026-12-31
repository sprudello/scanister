package ch.sprudello.scanister.achievement;

import java.util.Map;

public record AchievementDefinition(
    String code,
    String name,
    String description,
    String icon,
    String tier,
    boolean secret,
    String ruleType,
    Map<String, Object> ruleConfig,
    boolean active,
    int sortOrder) {}
