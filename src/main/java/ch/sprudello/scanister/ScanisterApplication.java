package ch.sprudello.scanister;

import ch.sprudello.scanister.auth.RecoveryCli;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

@SpringBootApplication
public class ScanisterApplication {

  public static void main(String[] args) {
    if (args.length > 0 && "--create-recovery-link".equals(args[0])) {
      if (args.length != 2) {
        System.err.println("Usage: --create-recovery-link <admin-display-name>");
        System.exit(2);
      }
      SpringApplication app = new SpringApplication(ScanisterApplication.class);
      app.setWebApplicationType(WebApplicationType.NONE);
      try (ConfigurableApplicationContext context = app.run()) {
        RecoveryCli cli = context.getBean(RecoveryCli.class);
        int code = cli.run(args[1], System.out, System.err);
        System.exit(code);
      }
      return;
    }
    SpringApplication.run(ScanisterApplication.class, args);
  }
}
