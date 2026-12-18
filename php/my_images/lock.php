<?php
require_once __DIR__ . '/common.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') myImagesJson(405, ['status' => 'error', 'message' => 'POST is required.']);
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    $input = myImagesInput();
    $token = (string)($input['unlockToken'] ?? '');
    if (preg_match('/^[a-f0-9]{64}$/', $token)) {
        $stmt = $db->prepare('DELETE FROM my_image_sessions WHERE token_hash = :token AND user_id = :uid');
        $stmt->execute([':token' => hash('sha256', $token), ':uid' => $uid]);
    }
    myImagesJson(200, ['status' => 'success']);
} catch (Throwable $error) { myImagesHandleError($error); }
