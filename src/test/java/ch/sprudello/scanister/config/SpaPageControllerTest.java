package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class SpaPageControllerTest {

  private MockMvc mockMvc;

  @BeforeEach
  void setUp() {
    mockMvc = MockMvcBuilders.standaloneSetup(new PageController(new SpaPageService())).build();
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "/about",
        "/account/delete",
        "/admin",
        "/admin/recycle",
        "/admin/users",
        "/achievements",
        "/collection",
        "/create",
        "/device-check",
        "/device-check/scan",
        "/feed",
        "/settings",
        "/settings/device-check",
        "/settings/device-check/scan",
        "/settings/invite",
        "/settings/notifications",
        "/settings/passkeys",
        "/settings/sync",
        "/install-guide",
        "/leaderboard",
        "/outbox",
        "/pending-scans",
        "/points",
        "/scan",
        "/search",
        "/editions/abc-123",
        "/catalog",
        "/catalog/brands/abc-123",
        "/catalog/flavours/abc-123",
        "/members/abc-123",
        "/wishlist",
        "/wrapped"
      })
  void spaPagesServeIndexHtmlForBrowserNavigation(String path) throws Exception {
    mockMvc
        .perform(get(path).accept(MediaType.TEXT_HTML))
        .andExpect(status().isOk())
        .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_HTML))
        .andExpect(content().string(containsString("<div id=\"root\">")));
  }

  @Test
  void indexHtmlIsOnTheClasspath() {
    assertThat(new ClassPathResource("static/index.html").exists()).isTrue();
  }
}
