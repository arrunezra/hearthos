
<?php
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, X-Requested-With");
header("Content-Type: application/json; charset=UTF-8");

require_once '../config/database.php';
require_once __DIR__ . '/../error_log_config.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

function response(int $status, array $data): void
{
    http_response_code($status);
    echo json_encode($data);
    exit();
}

try {
    $db = Database::getInstance();

    // GET: Fetch call history
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {

        $action = trim($_GET['action'] ?? 'list');
        $userId = trim($_GET['userId'] ?? '');

        if ($action !== 'list' || $userId === '') {
            response(400, [
                'success' => false,
                'message' => 'Invalid action or user ID.'
            ]);
        }

        $stmt = $db->prepare("
            SELECT
                call_log_id,
                number,
                name,
                call_date,
                duration_seconds,
                call_type,
                synced_at
            FROM phone_call_history
            WHERE user_id = :user_id
            ORDER BY call_date DESC
        ");

        $stmt->execute([
            ':user_id' => $userId
        ]);

        $records = $stmt->fetchAll(PDO::FETCH_ASSOC);

        response(200, [
            'success' => true,
            'total' => count($records),
            'data' => $records
        ]);
    }

    // POST: Delete selected call history
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {

        $input = json_decode(file_get_contents('php://input'), true);

        if (!is_array($input)) {
            response(400, [
                'success' => false,
                'message' => 'Invalid JSON request.'
            ]);
        }

        $action = trim($input['action'] ?? '');
        $userId = trim($input['userId'] ?? '');
        $ids = $input['callLogIds'] ?? [];

        if ($action !== 'delete' || $userId === '') {
            response(400, [
                'success' => false,
                'message' => 'Invalid action or user ID.'
            ]);
        }

        if (!is_array($ids) || count($ids) === 0) {
            response(400, [
                'success' => false,
                'message' => 'Select at least one call record.'
            ]);
        }

        $ids = array_values(array_unique(array_filter(
            array_map('trim', array_map('strval', $ids)),
            fn($id) => $id !== ''
        )));

        if (!$ids) {
            response(400, [
                'success' => false,
                'message' => 'No valid call record IDs supplied.'
            ]);
        }

        if (count($ids) > 500) {
            response(400, [
                'success' => false,
                'message' => 'Maximum 500 records can be deleted at once.'
            ]);
        }

        $placeholders = implode(
            ',',
            array_fill(0, count($ids), '?')
        );

        $stmt = $db->prepare("
            DELETE FROM phone_call_history
            WHERE user_id = ?
            AND call_log_id IN ($placeholders)
        ");

        $stmt->execute(array_merge([$userId], $ids));

        response(200, [
            'success' => true,
            'deleted' => $stmt->rowCount(),
            'message' => 'Selected call history deleted successfully.'
        ]);
    }

    response(405, [
        'success' => false,
        'message' => 'Method not allowed.'
    ]);

} catch (Throwable $e) {

    error_log(
        '[Phone Call History Manage API] ' . $e->getMessage()
    );

    response(500, [
        'success' => false,
        'message' => 'Unable to process call history request.'
    ]);
}
