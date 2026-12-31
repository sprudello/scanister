package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;

import java.time.ZoneId;
import org.junit.jupiter.api.Test;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;

class GroupTimeZoneConfigTest {

  @Test
  void defaultZoneIsEuropeZurich() {
    GroupTimeZoneConfig.GroupTimeZoneProperties properties =
        new GroupTimeZoneConfig.GroupTimeZoneProperties();
    assertThat(properties.getGroupTimeZone()).isEqualTo("Europe/Zurich");
    assertThat(new GroupTimeZoneConfig().groupTimeZone(properties))
        .isEqualTo(ZoneId.of("Europe/Zurich"));
  }

  @Test
  void validZoneBeanFromSpringContext() {
    // System properties outrank application.yml, unlike builder .properties()
    // (default properties), so set the zone as a system property.
    String previous = System.setProperty("scanister.group-time-zone", "America/New_York");
    try (ConfigurableApplicationContext context =
        new SpringApplicationBuilder(GroupTimeZoneConfig.class)
            .web(WebApplicationType.NONE)
            .run()) {
      assertThat(context.getBean(ZoneId.class)).isEqualTo(ZoneId.of("America/New_York"));
    } finally {
      restoreSystemProperty("scanister.group-time-zone", previous);
    }
  }

  private static void restoreSystemProperty(String key, String previous) {
    if (previous == null) {
      System.clearProperty(key);
    } else {
      System.setProperty(key, previous);
    }
  }

  @Test
  void defaultZoneBeanFromSpringContext() {
    try (ConfigurableApplicationContext context =
        new SpringApplicationBuilder(GroupTimeZoneConfig.class)
            .web(WebApplicationType.NONE)
            .run()) {
      assertThat(context.getBean(ZoneId.class)).isEqualTo(ZoneId.of("Europe/Zurich"));
    }
  }

  @Test
  void invalidZoneSetterThrows() {
    GroupTimeZoneConfig.GroupTimeZoneProperties properties =
        new GroupTimeZoneConfig.GroupTimeZoneProperties();
    assertThatThrownBy(() -> properties.setGroupTimeZone("Not/AZone"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Invalid GROUP_TIME_ZONE");
    assertThatThrownBy(() -> properties.setGroupTimeZone(""))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Invalid GROUP_TIME_ZONE");
    assertThatThrownBy(() -> properties.setGroupTimeZone(null))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Invalid GROUP_TIME_ZONE");
  }

  @Test
  void invalidZonePropertyFailsStartup() {
    String previous = System.setProperty("scanister.group-time-zone", "Not/AZone");
    Throwable thrown;
    try {
      thrown =
          catchThrowable(() ->
              new SpringApplicationBuilder(GroupTimeZoneConfig.class)
                  .web(WebApplicationType.NONE)
                  .run());
    } finally {
      restoreSystemProperty("scanister.group-time-zone", previous);
    }
    assertThat(thrown).isNotNull();
    boolean foundInvalidZoneCause = false;
    for (Throwable cause = thrown; cause != null; cause = cause.getCause()) {
      if (cause instanceof IllegalArgumentException
          && cause.getMessage() != null
          && cause.getMessage().contains("Invalid GROUP_TIME_ZONE")) {
        foundInvalidZoneCause = true;
        break;
      }
    }
    assertThat(foundInvalidZoneCause).isTrue();
  }
}
