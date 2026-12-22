<?php
declare(strict_types=1);

// Reuse the existing Firebase sign-in verification and database connection.
require_once __DIR__ . '/../my_images/common.php';

function reminderResponse(int $status, array $data): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $method = $_SERVER['REQUEST_METHOD'];
    if ($method !== 'GET' && $method !== 'POST') {
        reminderResponse(405, ['success' => false, 'message' => 'Method not allowed.']);
    }
    $uid = myImagesRequireUser();
    $db = Database::getInstance();
    $db->exec("CREATE TABLE IF NOT EXISTS reminders (
        user_id VARCHAR(128) NOT NULL,
        reminder_id VARCHAR(100) NOT NULL,
        reason VARCHAR(200) NOT NULL,
        timestamp_ms BIGINT UNSIGNED NOT NULL,
        PRIMARY KEY (user_id, reminder_id),
        INDEX idx_reminders_time (user_id, timestamp_ms)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    if ($method === 'GET') {
        $stmt = $db->prepare('SELECT reminder_id AS id, reason, timestamp_ms AS timestamp FROM reminders WHERE user_id = ? ORDER BY timestamp_ms');
        $stmt->execute([$uid]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$row) $row['timestamp'] = (int)$row['timestamp'];
        unset($row);
        reminderResponse(200, ['success' => true, 'reminders' => $rows]);
    }

    $input = json_decode((string)file_get_contents('php://input'), true);
    $action = $input['action'] ?? '';
    $id = $input['id'] ?? '';
    if (!is_string($id) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/', $id)) {
        reminderResponse(400, ['success' => false, 'message' => 'Invalid reminder ID.']);
    }
    if ($action === 'delete') {
        $stmt = $db->prepare('DELETE FROM reminders WHERE user_id = ? AND reminder_id = ?');
        $stmt->execute([$uid, $id]);
    } elseif ($action === 'save' || $action === 'import') {
        $reason = $input['reason'] ?? '';
        $timestamp = $input['timestamp'] ?? null;
        if (!is_string($reason) || trim($reason) === '' || mb_strlen($reason, 'UTF-8') > 200 ||
            !is_int($timestamp) || $timestamp <= 0 || $timestamp > 8640000000000000) {
            reminderResponse(400, ['success' => false, 'message' => 'Invalid reminder.']);
        }
        // Imports leave an existing server record unchanged.
        $sql = $action === 'import'
            ? 'INSERT INTO reminders (user_id, reminder_id, reason, timestamp_ms) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE reminder_id = reminder_id'
            : 'INSERT INTO reminders (user_id, reminder_id, reason, timestamp_ms) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE reason = VALUES(reason), timestamp_ms = VALUES(timestamp_ms)';
        $stmt = $db->prepare($sql);
        $stmt->execute([$uid, $id, trim($reason), $timestamp]);
    } else {
        reminderResponse(400, ['success' => false, 'message' => 'Invalid action.']);
    }
    reminderResponse(200, ['success' => true]);
} catch (Throwable $error) {
    error_log('[Reminders] ' . $error->getMessage());
    reminderResponse(500, ['success' => false, 'message' => 'Reminder operation failed.']);
}
