package ch.sprudello.scanister.off;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(OffProperties.class)
public class OffConfig {}
