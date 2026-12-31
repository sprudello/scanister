package ch.sprudello.scanister.config;

import java.time.DateTimeException;
import java.time.ZoneId;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(GroupTimeZoneConfig.GroupTimeZoneProperties.class)
public class GroupTimeZoneConfig {

  @Bean
  public ZoneId groupTimeZone(GroupTimeZoneProperties properties) {
    return ZoneId.of(properties.getGroupTimeZone());
  }

  @ConfigurationProperties(prefix = "scanister")
  public static class GroupTimeZoneProperties {

    private String groupTimeZone = "Europe/Zurich";

    public String getGroupTimeZone() {
      return groupTimeZone;
    }

    public void setGroupTimeZone(String groupTimeZone) {
      if (groupTimeZone == null || groupTimeZone.isBlank()) {
        throw new IllegalArgumentException("Invalid GROUP_TIME_ZONE: " + groupTimeZone);
      }
      try {
        ZoneId.of(groupTimeZone);
      } catch (DateTimeException e) {
        throw new IllegalArgumentException("Invalid GROUP_TIME_ZONE: " + groupTimeZone, e);
      }
      this.groupTimeZone = groupTimeZone;
    }
  }
}
