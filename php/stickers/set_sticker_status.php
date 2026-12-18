<?php
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With");
header("Content-Type: application/json; charset=UTF-8");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(["status" => "error", "message" => "POST is required."]);
    exit();
}

require_once '../config/database.php';
if (file_exists(__DIR__ . '/../error_log_config.php')) {
    require_once __DIR__ . '/../error_log_config.php';
}

try {
    $rawInput = file_get_contents('php://input');
    $payload = json_decode($rawInput, true);
    if (!is_array($payload)) {
        $payload = $_POST;
    }

    $stickerId = isset($payload['sticker_id']) ? trim((string)$payload['sticker_id']) : '';
    $rawActive = $payload['is_active'] ?? null;
    if ($stickerId === '') {
        throw new InvalidArgumentException('Sticker ID is required.');
    }
    if (!in_array((string)$rawActive, ['0', '1'], true)) {
        throw new InvalidArgumentException('is_active must be 0 or 1.');
    }
    $isActive = (int)$rawActive;

    $db = Database::getInstance();
    $conn = method_exists($db, 'getConnection') ? $db->getConnection() : $db;
    $stmt = $conn->prepare(
        'UPDATE stickers SET is_active = :is_active WHERE sticker_id = :sticker_id'
    );
    $stmt->bindValue(':is_active', $isActive, PDO::PARAM_INT);
    $stmt->bindValue(':sticker_id', $stickerId, PDO::PARAM_STR);
    $stmt->execute();

    if ($stmt->rowCount() === 0) {
        $check = $conn->prepare('SELECT is_active FROM stickers WHERE sticker_id = :sticker_id LIMIT 1');
        $check->execute([':sticker_id' => $stickerId]);
        $row = $check->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            http_response_code(404);
            echo json_encode(["status" => "error", "message" => "Sticker not found."]);
            exit();
        }
    }

    echo json_encode([
        "status" => "success",
        "message" => $isActive ? "Sticker enabled." : "Sticker disabled.",
        "data" => ["id" => $stickerId, "is_active" => $isActive]
    ]);
} catch (InvalidArgumentException $ex) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => $ex->getMessage()]);
} catch (Throwable $ex) {
    error_log("Set Sticker Status Error: " . $ex->getMessage());
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Could not update sticker status."]);
}
?>
