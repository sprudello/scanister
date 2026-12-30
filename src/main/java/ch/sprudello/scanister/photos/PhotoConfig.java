package ch.sprudello.scanister.photos;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(PhotoProperties.class)
public class PhotoConfig {}
