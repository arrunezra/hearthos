<?php
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With");
header("Content-Type: application/json; charset=UTF-8");

// Handle preflight CORS request
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

ini_set('display_errors', 0);
error_reporting(E_ALL);

try {
    require_once '../config/database.php';
    if (file_exists(__DIR__ . '/../error_log_config.php')) {
        require_once __DIR__ . '/../error_log_config.php'; 
    }

    $db = Database::getInstance();
    $conn = method_exists($db, 'getConnection') ? $db->getConnection() : $db;

    // 1. Read parameters
    $page   = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
    $limit  = isset($_GET['limit']) ? min(100, max(1, (int)$_GET['limit'])) : 20;
    $offset = ($page - 1) * $limit;

    // 🚀 Read role and rating parameters
    $role   = isset($_GET['role']) ? trim(strtolower($_GET['role'])) : 'user';
    $rating = isset($_GET['rating']) ? trim(strtolower($_GET['rating'])) : 'normal';
    $rawIsSticker = isset($_GET['is_sticker']) ? strtolower(trim((string)$_GET['is_sticker'])) : '1';
    $isSticker = in_array($rawIsSticker, ['1', 'true', 'yes'], true) ? 1 : 0;
    $isAdmin = ($role === 'admin');
    $requestedStatus = isset($_GET['status']) ? strtolower(trim((string)$_GET['status'])) : 'active';
    $isActive = ($isAdmin && $requestedStatus === 'inactive') ? 0 : 1;

    // Only admin screens can request inactive rows or all ratings.
    if (!$isAdmin) {
        $rating = 'normal';
    }

    $whereClause = "WHERE is_active = :is_active AND is_sticker = :is_sticker";
    if ($rating !== 'all') {
        $targetRating = ($isAdmin && $rating === 'nsfw') ? 'nsfw' : 'normal';
        $whereClause .= " AND rating = :rating";
    }

    // 3. Query total count
    $countSql = "SELECT COUNT(*) AS total FROM stickers " . $whereClause;
    $countStmt = $conn->prepare($countSql);
    
    $countStmt->bindValue(':is_active', $isActive, PDO::PARAM_INT);
    $countStmt->bindValue(':is_sticker', $isSticker, PDO::PARAM_INT);
    if ($rating !== 'all') {
        $countStmt->bindValue(':rating', $targetRating, PDO::PARAM_STR);
    }
    
    $countStmt->execute();
    $totalCount = (int)$countStmt->fetch(PDO::FETCH_ASSOC)['total'];

    // 4. Query paginated records
    $sql = "SELECT sticker_id AS id, name, type, rating, is_sticker, url
            FROM stickers 
            " . $whereClause . " 
            ORDER BY id DESC 
            LIMIT :limit OFFSET :offset";

    $stmt = $conn->prepare($sql);
    
    $stmt->bindValue(':is_active', $isActive, PDO::PARAM_INT);
    $stmt->bindValue(':is_sticker', $isSticker, PDO::PARAM_INT);
    if ($rating !== 'all') {
        $stmt->bindValue(':rating', $targetRating, PDO::PARAM_STR);
    }
    
    $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
    $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
    $stmt->execute();
    
    $stickers = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // 5. Return JSON response
    http_response_code(200);
    echo json_encode([
        "status"  => "success",
        "page"    => $page,
        "limit"   => $limit,
        "total"   => $totalCount,
        "hasMore" => ($offset + count($stickers)) < $totalCount,
        "data"    => $stickers ?: []
    ]);

} catch (PDOException $e) {
    error_log("Action Error Trace (PDO): " . $e->getMessage());

    http_response_code(500);
    echo json_encode([
        "status"  => "error",
        "message" => "Database Query Failed: " . $e->getMessage()
    ]);
} catch (Exception $e) {
    error_log("Action Error Trace (General): " . $e->getMessage());

    http_response_code(500);
    echo json_encode([
        "status"  => "error",
        "message" => $e->getMessage()
    ]);
}
?>
