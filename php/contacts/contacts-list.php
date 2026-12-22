
<?php

header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, OPTIONS");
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

    $userId = isset($_GET['userid'])
        ? trim($_GET['userid'])
        : '';

    if (empty($userId)) {
        http_response_code(400);

        echo json_encode([
            "success" => false,
            "message" => "User ID is required."
        ]);
        exit();
    }

    $stmt = $db->prepare("
        SELECT
            id,
            user_id,
            name,
            phone_numbers,
            emails,
            organization,
            created_at
        FROM contact_backups
        WHERE user_id = ?
        ORDER BY name ASC
    ");

    $stmt->execute([$userId]);

    $contacts = $stmt->fetchAll(PDO::FETCH_ASSOC);

    foreach ($contacts as &$contact) {
        $contact['phoneNumbers'] =
            json_decode($contact['phone_numbers'], true) ?? [];

        $contact['emails'] =
            json_decode($contact['emails'], true) ?? [];

        unset(
            $contact['phone_numbers'],
            $contact['emails']
        );
    }

    unset($contact);

    echo json_encode([
        "success" => true,
        "total" => count($contacts),
        "data" => $contacts
    ]);

} catch (Throwable $ex) {

    error_log("Contact list error: " . $ex->getMessage());

    http_response_code(500);

    echo json_encode([
        "success" => false,
        "message" => "Unable to retrieve contacts."
    ]);
}
