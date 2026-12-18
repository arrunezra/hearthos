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
    $stmt = $db->prepare('SELECT storage_name, mime_type FROM my_images WHERE id = :id AND user_id = :uid LIMIT 1');
    $stmt->execute([':id' => $id, ':uid' => $uid]);
    $image = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$image) myImagesJson(404, ['status' => 'error', 'message' => 'Image was not found.']);
    $path = myImagesStorageDirectory() . DIRECTORY_SEPARATOR . $image['storage_name'] . '.enc';
    $encrypted = file_get_contents($path);
    if (!is_string($encrypted)) myImagesJson(404, ['status' => 'error', 'message' => 'Encrypted image file is missing.']);
    $plainBytes = myImagesDecrypt($encrypted);
    // This endpoint returns raw binary. Prevent output compression or buffered
    // PHP notices from changing the payload length expected by the mobile downloader.
    @ini_set('zlib.output_compression', '0');
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: ' . $image['mime_type']);
    // Let the web server frame the response (usually chunked transfer). A
    // manually declared length can disagree if a proxy/web server transforms
    // the binary response, which makes ReactNativeBlobUtil report interruption.
    header('Content-Disposition: inline');
    header('Cache-Control: private, no-store, no-transform');
    echo $plainBytes;
} catch (Throwable $error) { myImagesHandleError($error); }
