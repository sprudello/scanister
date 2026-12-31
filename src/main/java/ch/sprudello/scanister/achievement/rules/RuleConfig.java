package ch.sprudello.scanister.achievement.rules;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

public final class RuleConfig {

  private final Map<String, Object> values;

  public RuleConfig(Map<String, Object> values) {
    this.values =
        values == null
            ? Collections.emptyMap()
            : Collections.unmodifiableMap(new LinkedHashMap<>(values));
  }

  public Object raw(String key) {
    return values.get(key);
  }

  public boolean has(String key) {
    return values.containsKey(key);
  }

  public String string(String key) {
    Object value = values.get(key);
    if (!(value instanceof String stringValue)) {
      throw new IllegalStateException("Rule config '" + key + "' must be a string");
    }
    return stringValue;
  }

  public int intValue(String key) {
    Object value = values.get(key);
    if (!(value instanceof Number number)) {
      throw new IllegalStateException("Rule config '" + key + "' must be a number");
    }
    return number.intValue();
  }

  public Integer optionalInt(String key) {
    if (!values.containsKey(key)) {
      return null;
    }
    Object value = values.get(key);
    if (!(value instanceof Number number)) {
      throw new IllegalStateException("Rule config '" + key + "' must be a number");
    }
    return number.intValue();
  }
}
