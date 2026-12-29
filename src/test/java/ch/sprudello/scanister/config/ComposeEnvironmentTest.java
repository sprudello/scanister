package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/**
 * Verifies that docker-compose.yml passes every runtime variable from .env.example to the app
 * service via .env interpolation, and that Spring placeholders in application.yml are covered.
 */
class ComposeEnvironmentTest {

  private static final Pattern ENV_EXAMPLE_KEY = Pattern.compile("^([A-Z][A-Z0-9_]*)=");
  private static final Pattern APP_ENV_ENTRY =
      Pattern.compile("^      ([A-Z][A-Z0-9_]*):\\s*(.+)$");
  private static final Pattern SPRING_PLACEHOLDER = Pattern.compile("\\$\\{([A-Z][A-Z0-9_]*)");

  @Test
  void everyRuntimeVariableFromEnvExampleIsPassedToApp() throws IOException {
    Map<String, String> appEnv = parseAppEnvironment();
    Set<String> envExampleKeys = parseEnvExampleKeys();
    String composeText = readRepoFile("docker-compose.yml");

    for (String key : envExampleKeys) {
      if (key.equals("HOST_PORT") || key.equals("SCANISTER_DATA_DIR")) {
        continue;
      }
      assertThat(appEnv)
          .as("missing %s in docker-compose.yml app.environment", key)
          .containsKey(key);
      assertThat(appEnv.get(key))
          .as("%s in docker-compose.yml app.environment must use .env interpolation", key)
          .contains("${" + key);
    }

    assertThat(composeText).contains("${HOST_PORT");
    assertThat(composeText).contains("${SCANISTER_DATA_DIR");
  }

  @Test
  void springPlaceholderNamesMatchComposeAppEnvironment() throws IOException {
    Map<String, String> appEnv = parseAppEnvironment();
    Set<String> placeholders = parseSpringPlaceholders();

    assertThat(placeholders).isNotEmpty();
    for (String key : placeholders) {
      assertThat(appEnv)
          .as("application.yml placeholder %s missing from docker-compose.yml app.environment", key)
          .containsKey(key);
    }
  }

  @Test
  void appServiceBuildsRuntimeStageAndDoesNotMountSources() throws IOException {
    String composeText = readRepoFile("docker-compose.yml");
    String appBlock = extractServiceBlock(composeText, "app");
    String devBlock = extractServiceBlock(composeText, "dev");

    assertThat(appBlock).contains("target: runtime");
    assertThat(appBlock).doesNotContain("target: dev");
    assertThat(appBlock).doesNotContain("./src:/workspace/src");
    assertThat(appBlock).doesNotContain("./pom.xml:/workspace/pom.xml");
    assertThat(appBlock).contains("healthcheck");
    assertThat(appBlock).contains("restart:");

    assertThat(devBlock).contains("profiles:");
    assertThat(devBlock).contains("test");
    assertThat(devBlock).contains("target: dev");
  }

  private static String readRepoFile(String relativePath) throws IOException {
    return Files.readString(Path.of("").toAbsolutePath().resolve(relativePath));
  }

  private static Set<String> parseEnvExampleKeys() throws IOException {
    Set<String> keys = new LinkedHashSet<>();
    for (String line : readRepoFile(".env.example").lines().toList()) {
      Matcher matcher = ENV_EXAMPLE_KEY.matcher(line);
      if (matcher.matches()) {
        keys.add(matcher.group(1));
      }
    }
    return keys;
  }

  private static Map<String, String> parseAppEnvironment() throws IOException {
    String appBlock = extractServiceBlock(readRepoFile("docker-compose.yml"), "app");
    Map<String, String> env = new LinkedHashMap<>();
    boolean inEnvironment = false;
    for (String line : appBlock.lines().toList()) {
      if (!inEnvironment) {
        if (line.equals("    environment:")) {
          inEnvironment = true;
        }
        continue;
      }
      Matcher matcher = APP_ENV_ENTRY.matcher(line);
      if (matcher.matches()) {
        env.put(matcher.group(1), matcher.group(2).trim());
      } else if (!line.isBlank() && !line.startsWith("      ")) {
        break;
      }
    }
    return env;
  }

  private static Set<String> parseSpringPlaceholders() throws IOException {
    Set<String> names = new LinkedHashSet<>();
    Matcher matcher =
        SPRING_PLACEHOLDER.matcher(readRepoFile("src/main/resources/application.yml"));
    while (matcher.find()) {
      names.add(matcher.group(1));
    }
    return names;
  }

  /** Extracts the block of a top-level service (2-space indent) up to the next service line. */
  private static String extractServiceBlock(String composeText, String serviceName) {
    StringBuilder block = new StringBuilder();
    boolean inService = false;
    for (String line : composeText.lines().toList()) {
      if (!inService) {
        if (line.equals("  " + serviceName + ":")) {
          inService = true;
        }
        continue;
      }
      if (line.startsWith("  ") && !line.startsWith("    ")) {
        break;
      }
      block.append(line).append('\n');
    }
    assertThat(block).as("service %s not found in docker-compose.yml", serviceName).isNotEmpty();
    return block.toString();
  }
}
