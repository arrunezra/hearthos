<?php
require_once __DIR__ . '/session.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') myImagesJson(405, ['status' => 'error', 'message' => 'POST is required.']);
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    $input = myImagesInput();
    myImagesRequireUnlockedSession($db, $uid, $input);
    $id = filter_var($input['id'] ?? null, FILTER_VALIDATE_INT);
    if (!$id || $id < 1) myImagesJson(400, ['status' => 'error', 'message' => 'Image ID is invalid.']);
    $stmt = $db->prepare('SELECT storage_name FROM my_images WHERE id = :id AND user_id = :uid LIMIT 1');
    $stmt->execute([':id' => $id, ':uid' => $uid]);
    $storageName = $stmt->fetchColumn();
    if (!is_string($storageName)) myImagesJson(404, ['status' => 'error', 'message' => 'Image was not found.']);
    $delete = $db->prepare('DELETE FROM my_images WHERE id = :id AND user_id = :uid');
    $delete->execute([':id' => $id, ':uid' => $uid]);
    @unlink(myImagesStorageDirectory() . DIRECTORY_SEPARATOR . $storageName . '.enc');
    myImagesJson(200, ['status' => 'success', 'message' => 'Image deleted.']);
} catch (Throwable $error) { myImagesHandleError($error); }
