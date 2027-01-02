package ch.sprudello.scanister.common;

import ch.sprudello.scanister.auth.ApiException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Early request-body size cap for the public JSON POST endpoints, before Spring MVC. These
 * endpoints are reachable without authentication, so they are capped here (before {@code
 * AuthFilter}) with the {@link JsonBody#MAX_BODY_BYTES} limit: rejected on declared length and
 * wrapped so streamed reads beyond the limit throw a 400 {@link ApiException}. All other requests
 * (including multipart uploads and protected endpoints) pass through untouched; their bodies are
 * capped after auth/role checks by the controller's {@code JsonBody.read}/{@code
 * JsonBody.readBounded} calls.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class RequestBodyLimitFilter extends OncePerRequestFilter {

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    if (!isPublicJsonEndpoint(request)) {
      filterChain.doFilter(request, response);
      return;
    }

    int limit = JsonBody.MAX_BODY_BYTES;

    if (request.getContentLengthLong() > limit) {
      response.setStatus(HttpServletResponse.SC_BAD_REQUEST);
      response.setContentType("application/json");
      response
          .getWriter()
          .write(
              "{\"error\":{\"code\":\"INVALID_REQUEST\",\"message\":\"Request body too large\"}}");
      return;
    }

    filterChain.doFilter(new LimitedRequestWrapper(request, limit), response);
  }

  private static boolean isPublicJsonEndpoint(HttpServletRequest request) {
    if (!"POST".equalsIgnoreCase(request.getMethod())) {
      return false;
    }
    String uri = request.getRequestURI();
    return "/api/auth/setup".equals(uri)
        || "/api/auth/passkeys/options".equals(uri)
        || "/api/auth/passkeys/complete".equals(uri)
        || (uri.startsWith("/invite/") && uri.endsWith("/accept"))
        || (uri.startsWith("/recover/") && uri.endsWith("/complete"));
  }

  private static final class LimitedRequestWrapper extends HttpServletRequestWrapper {

    private final HttpServletRequest originalRequest;
    private final int limit;
    private ServletInputStream cachedStream;
    private BufferedReader cachedReader;

    LimitedRequestWrapper(HttpServletRequest request, int limit) {
      super(request);
      this.originalRequest = request;
      this.limit = limit;
    }

    @Override
    public ServletInputStream getInputStream() throws IOException {
      if (cachedStream == null) {
        cachedStream = new LimitedInputStream(super.getInputStream(), limit);
      }
      return cachedStream;
    }

    @Override
    public BufferedReader getReader() throws IOException {
      if (cachedReader == null) {
        String encoding = originalRequest.getCharacterEncoding();
        if (encoding == null || encoding.isBlank()) {
          encoding = StandardCharsets.UTF_8.name();
        }
        try {
          cachedReader = new BufferedReader(new InputStreamReader(getInputStream(), encoding));
        } catch (UnsupportedEncodingException | IllegalArgumentException e) {
          cachedReader =
              new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
        }
      }
      return cachedReader;
    }
  }

  private static final class LimitedInputStream extends ServletInputStream {

    private final ServletInputStream delegate;
    private final int limit;
    private int totalRead;

    LimitedInputStream(ServletInputStream delegate, int limit) {
      this.delegate = delegate;
      this.limit = limit;
    }

    @Override
    public int read() throws IOException {
      int value = delegate.read();
      if (value != -1) {
        totalRead++;
        if (totalRead > limit) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
        }
      }
      return value;
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
      int read = delegate.read(b, off, len);
      if (read != -1) {
        totalRead += read;
        if (totalRead > limit) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
        }
      }
      return read;
    }

    @Override
    public boolean isFinished() {
      return delegate.isFinished();
    }

    @Override
    public boolean isReady() {
      return delegate.isReady();
    }

    @Override
    public void setReadListener(ReadListener readListener) {
      delegate.setReadListener(readListener);
    }

    @Override
    public int available() throws IOException {
      return delegate.available();
    }

    @Override
    public void close() throws IOException {
      delegate.close();
    }
  }
}
