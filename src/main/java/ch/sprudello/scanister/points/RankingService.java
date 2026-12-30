package ch.sprudello.scanister.points;

import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Group ranking service (E4-S2). */
@Service
public class RankingService {

  private final PointsService pointsService;

  public RankingService(PointsService pointsService) {
    this.pointsService = pointsService;
  }

  /**
   * Computes the group ranking for all active members.
   *
   * @param currentUserId id of the currently authenticated user (for isCurrentUser flag)
   * @return list of ranked users with points, discoveries, and user summary
   */
  public List<Map<String, Object>> ranking(String currentUserId) {
    return pointsService.ranking(currentUserId);
  }
}
