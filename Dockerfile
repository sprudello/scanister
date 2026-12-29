# syntax=docker/dockerfile:1
ARG SCANISTER_VERSION=0.0.0-dev

FROM node:22-alpine AS frontend-build
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM maven:3.9-eclipse-temurin-25 AS build
ARG SCANISTER_VERSION
WORKDIR /workspace
COPY pom.xml .
COPY .mvn .mvn
COPY mvnw .
RUN chmod +x mvnw
RUN ./mvnw -B -q dependency:go-offline
COPY src src
COPY --from=frontend-build /frontend/dist src/main/resources/static
RUN ./mvnw -B -q package -DskipTests -Drevision="${SCANISTER_VERSION}"

FROM eclipse-temurin:25-jdk-alpine AS dev
ARG SCANISTER_VERSION
ARG SCANISTER_UID=1000
ARG SCANISTER_GID=1000
WORKDIR /workspace
COPY --from=build /workspace /workspace
COPY --from=build /workspace/target/*.jar /app/app.jar
COPY --from=build /root/.m2 /home/scanister/.m2
RUN addgroup -g ${SCANISTER_GID} -S scanister \
  && adduser -u ${SCANISTER_UID} -S -G scanister -h /home/scanister scanister \
  && chown -R scanister:scanister /workspace /home/scanister /app
USER scanister
ENV HOME=/home/scanister
ENV SCANISTER_VERSION=${SCANISTER_VERSION}
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:8080/health | grep -q '"status":"ok"' || exit 1
CMD ["java", "-XX:MaxRAMPercentage=60", "-XX:+UseSerialGC", "-jar", "/app/app.jar"]

FROM eclipse-temurin:25-jre-alpine AS runtime
ARG SCANISTER_VERSION
ARG SCANISTER_UID=1000
ARG SCANISTER_GID=1000
RUN addgroup -g ${SCANISTER_GID} -S scanister \
  && adduser -u ${SCANISTER_UID} -S -G scanister -h /home/scanister scanister
WORKDIR /app
COPY --from=build /workspace/target/*.jar app.jar
USER scanister
ENV HOME=/home/scanister
ENV SCANISTER_VERSION=${SCANISTER_VERSION}
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:8080/health | grep -q '"status":"ok"' || exit 1
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=60", "-XX:+UseSerialGC", "-jar", "app.jar"]
