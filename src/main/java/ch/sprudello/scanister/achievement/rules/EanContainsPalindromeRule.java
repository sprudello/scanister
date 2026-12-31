package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class EanContainsPalindromeRule implements AchievementRule {

  @Override
  public String type() {
    return "EAN_CONTAINS_PALINDROME";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int minLength = config.intValue("minLength");
    return context.userFinds().stream()
        .anyMatch(f ->
            context.snapshot().clusterEanCodes(f.canonicalId()).stream()
                .anyMatch(code -> hasPalindromeSubstring(code, minLength)));
  }

  static boolean hasPalindromeSubstring(String code, int minLength) {
    if (code == null || minLength <= 0 || code.length() < minLength) {
      return false;
    }
    for (int length = minLength; length <= code.length(); length++) {
      for (int start = 0; start + length <= code.length(); start++) {
        if (isDigitPalindrome(code, start, length)) {
          return true;
        }
      }
    }
    return false;
  }

  private static boolean isDigitPalindrome(String code, int start, int length) {
    for (int i = 0; i < length; i++) {
      char c = code.charAt(start + i);
      if (!Character.isDigit(c)) {
        return false;
      }
      if (c != code.charAt(start + length - 1 - i)) {
        return false;
      }
    }
    return true;
  }
}
