<?php
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With");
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

    /*
     * SECURITY REQUIRED BEFORE PRODUCTION:
     * Verify Firebase ID token from Authorization header using Firebase Admin SDK.
     * Derive caller UID from the verified token and authorize the requested userId.
     */

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $userId = trim($_GET['userId'] ?? '');
        if ($userId === '') {
            response(400, ['success' => false, 'message' => 'userId is required.']);
        }

        $stmt = $db->prepare("SELECT last_sync_at FROM phone_call_sync_state WHERE user_id = ? LIMIT 1");
        $stmt->execute([$userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        response(200, [
            'success' => true,
            'lastSyncAt' => (int)($row['last_sync_at'] ?? 0)
        ]);
    }

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        if (!is_array($input)) {
            response(400, ['success' => false, 'message' => 'Invalid JSON request.']);
        }

        $userId = trim($input['userId'] ?? '');
        $records = $input['records'] ?? [];
        if ($userId === '' || !is_array($records) || count($records) === 0) {
            response(400, ['success' => false, 'message' => 'userId and non-empty records are required.']);
        }
        if (count($records) > 50) {
            response(400, ['success' => false, 'message' => 'Maximum 50 records allowed per request.']);
        }

        $db->beginTransaction();
        $check = $db->prepare("SELECT id FROM phone_call_history WHERE user_id = ? AND call_log_id = ? LIMIT 1");
        $save = $db->prepare("INSERT INTO phone_call_history
            (user_id, call_log_id, number, name, call_date, duration_seconds, call_type)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE number = VALUES(number), name = VALUES(name),
            call_date = VALUES(call_date), duration_seconds = VALUES(duration_seconds),
            call_type = VALUES(call_type)");

        $inserted = 0;
        $updated = 0;
        $processed = 0;
        $maxDate = 0;

        foreach ($records as $record) {
            if (!is_array($record) || !isset($record['id'])) continue;
            $callLogId = trim((string)$record['id']);
            if ($callLogId === '') continue;

            $date = max(0, (int)($record['date'] ?? 0));
            $check->execute([$userId, $callLogId]);
            $exists = $check->fetch(PDO::FETCH_ASSOC);

            $save->execute([
                $userId,
                $callLogId,
                substr((string)($record['number'] ?? ''), 0, 50),
                substr((string)($record['name'] ?? ''), 0, 255),
                $date,
                max(0, (int)($record['durationSeconds'] ?? 0)),
                (int)($record['type'] ?? 0)
            ]);

            $exists ? $updated++ : $inserted++;
            $processed++;
            $maxDate = max($maxDate, $date);
        }

        if ($processed === 0) {
            $db->rollBack();
            response(400, ['success' => false, 'message' => 'No valid call history records supplied.']);
        }

        // Store the maximum date from this successful batch, not current time.
        $state = $db->prepare("INSERT INTO phone_call_sync_state (user_id, last_sync_at)
            VALUES (?, ?)
            ON DUPLICATE KEY UPDATE last_sync_at = GREATEST(last_sync_at, VALUES(last_sync_at))");
        $state->execute([$userId, $maxDate]);
        $db->commit();

        response(200, [
            'success' => true,
            'message' => 'Call history synced successfully.',
            'lastSyncAt' => $maxDate,
            'statistics' => [
                'received' => count($records),
                'processed' => $processed,
                'inserted' => $inserted,
                'updated' => $updated
            ]
        ]);
    }

    response(405, ['success' => false, 'message' => 'Method not allowed.']);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('[Phone Call History Sync API] ' . $e->getMessage());
    response(500, ['success' => false, 'message' => 'Unable to sync call history.']);
}
