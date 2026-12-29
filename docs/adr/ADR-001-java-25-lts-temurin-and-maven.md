## ADR-001 — Java 25 LTS (Eclipse Temurin) and Maven

- **Status:** Accepted
- **Context:** The project needs a boring, well-supported JVM toolchain with strong IDE and CI support. Eclipse Temurin provides long-term supported OpenJDK builds without licensing concerns. Maven is the established build tool for Spring Boot projects.
- **Decision:** Use Java 25 LTS via Eclipse Temurin base images with Maven wrapper (mvnw). The project uses groupId `ch.sprudello` and artifactId `scanister`. The `pom.xml` version defaults to `${revision}` with value `0.0.0-dev`. Spotless with Google Java Format enforces consistent code style across all Java sources.
- **Consequences:** Contributors need a Java 25-compatible environment. Docker images use Eclipse Temurin Java 25 runtime. The Maven wrapper ensures reproducible builds without requiring a system-wide Maven installation. Spotless runs automatically in CI and can be run locally with `./mvnw spotless:check`.
