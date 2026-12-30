# syntax=docker/dockerfile:1
ARG SCANISTER_VERSION=0.0.0-dev

FROM node:22-alpine AS frontend-build
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_OPEN_FOOD_FACTS_BASE_URL=https://world.openfoodfacts.org
ARG VITE_APP_VERSION=1.0
ENV VITE_OPEN_FOOD_FACTS_BASE_URL=${VITE_OPEN_FOOD_FACTS_BASE_URL} VITE_APP_VERSION=${VITE_APP_VERSION}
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
RUN apk add --no-cache su-exec
COPY docker-entrypoint.sh /usr/local/bin/scanister-entrypoint
RUN chmod +x /usr/local/bin/scanister-entrypoint \
  && addgroup -g ${SCANISTER_GID} -S scanister \
  && adduser -u ${SCANISTER_UID} -S -G scanister -h /home/scanister scanister \
  && mkdir -p /data && chown scanister:scanister /data \
  && chown -R scanister:scanister /workspace /home/scanister /app
ENV HOME=/home/scanister
ENV SCANISTER_VERSION=${SCANISTER_VERSION}
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:8080/health | grep -q '"status":"ok"' || exit 1
ENTRYPOINT ["/usr/local/bin/scanister-entrypoint"]
CMD ["java", "-XX:MaxRAMPercentage=60", "-XX:+UseSerialGC", "-jar", "/app/app.jar"]

FROM eclipse-temurin:25-jre-alpine AS runtime
ARG SCANISTER_VERSION
ARG SCANISTER_UID=1000
ARG SCANISTER_GID=1000
RUN apk add --no-cache su-exec \
  && addgroup -g ${SCANISTER_GID} -S scanister \
  && adduser -u ${SCANISTER_UID} -S -G scanister -h /home/scanister scanister \
  && mkdir -p /data && chown scanister:scanister /data
COPY docker-entrypoint.sh /usr/local/bin/scanister-entrypoint
RUN chmod +x /usr/local/bin/scanister-entrypoint
WORKDIR /app
COPY --from=build /workspace/target/*.jar app.jar
ENV HOME=/home/scanister
ENV SCANISTER_VERSION=${SCANISTER_VERSION}
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:8080/health | grep -q '"status":"ok"' || exit 1
ENTRYPOINT ["/usr/local/bin/scanister-entrypoint"]
CMD ["java", "-XX:MaxRAMPercentage=60", "-XX:+UseSerialGC", "-jar", "app.jar"]
