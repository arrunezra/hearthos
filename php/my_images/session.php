<?php
require_once __DIR__ . '/common.php';
function myImagesRequireUnlockedSession(PDO $db, string $uid, array $input): void {
    $token = (string)($input['unlockToken'] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) myImagesJson(401, ['status' => 'error', 'message' => 'Unlock My Images to continue.']);
    $stmt = $db->prepare('SELECT token_hash FROM my_image_sessions WHERE token_hash = :token AND user_id = :uid AND expires_at > UTC_TIMESTAMP() LIMIT 1');
    $stmt->execute([':token' => hash('sha256', $token), ':uid' => $uid]);
    if (!$stmt->fetchColumn()) myImagesJson(401, ['status' => 'error', 'message' => 'My Images session expired. Unlock again.']);
}
