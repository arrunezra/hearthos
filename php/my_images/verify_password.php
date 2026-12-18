<?php
require_once __DIR__ . '/common.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') myImagesJson(405, ['status' => 'error', 'message' => 'POST is required.']);
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    $input = myImagesInput();
    myImagesVerifyPassword($db, $uid, (string)($input['password'] ?? ''));
    $sessionToken = bin2hex(random_bytes(32));
    $sessionHash = hash('sha256', $sessionToken);
    $expiresAt = date('Y-m-d H:i:s', time() + 900);
    $stmt = $db->prepare('INSERT INTO my_image_sessions (token_hash, user_id, expires_at) VALUES (:token, :uid, :expires)');
    $stmt->execute([':token' => $sessionHash, ':uid' => $uid, ':expires' => $expiresAt]);
    myImagesJson(200, ['status' => 'success', 'unlockToken' => $sessionToken, 'expiresInSeconds' => 900]);
} catch (Throwable $error) { myImagesHandleError($error); }
