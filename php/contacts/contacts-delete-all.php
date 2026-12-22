
<?php

header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization");
header("Content-Type: application/json; charset=UTF-8");

require_once '../config/database.php';
require_once __DIR__ . '/../error_log_config.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

try {

    $db = Database::getInstance();

    $input = json_decode(file_get_contents("php://input"), true);

    $userId = trim($input['userId'] ?? '');

    if (empty($userId)) {
        http_response_code(400);

        echo json_encode([
            "success" => false,
            "message" => "User ID is required."
        ]);
        exit();
    }

    $stmt = $db->prepare("
        DELETE FROM contact_backups
        WHERE user_id = ?
    ");

    $stmt->execute([$userId]);

    echo json_encode([
        "success" => true,
        "deleted" => $stmt->rowCount(),
        "message" => "All contacts deleted successfully."
    ]);

} catch (Throwable $ex) {

    error_log("Contact delete error: " . $ex->getMessage());

    http_response_code(500);

    echo json_encode([
        "success" => false,
        "message" => "Unable to delete contacts."
    ]);
}
