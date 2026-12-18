<?php
require_once __DIR__ . '/session.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') myImagesJson(405, ['status' => 'error', 'message' => 'POST is required.']);
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    $input = myImagesInput();
    myImagesRequireUnlockedSession($db, $uid, $input);
    $stmt = $db->prepare('SELECT id, original_name AS name, mime_type AS mimeType, byte_size AS byteSize, created_at AS createdAt FROM my_images WHERE user_id = :uid ORDER BY created_at DESC, id DESC');
    $stmt->execute([':uid' => $uid]);
    myImagesJson(200, ['status' => 'success', 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
} catch (Throwable $error) { myImagesHandleError($error); }
