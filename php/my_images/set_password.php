<?php
require_once __DIR__ . '/common.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') myImagesJson(405, ['status' => 'error', 'message' => 'POST is required.']);
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    $input = myImagesInput();
    $password = (string)($input['password'] ?? '');
    if (strlen($password) < 8 || strlen($password) > 128) myImagesJson(400, ['status' => 'error', 'message' => 'Use a password between 8 and 128 characters.']);
    if (myImagesPasswordHash($db, $uid)) myImagesJson(409, ['status' => 'error', 'message' => 'A My Images password is already set.']);
    $stmt = $db->prepare('INSERT INTO my_image_passwords (user_id, password_hash) VALUES (:uid, :hash)');
    $stmt->execute([':uid' => $uid, ':hash' => password_hash($password, PASSWORD_DEFAULT)]);
    myImagesJson(200, ['status' => 'success', 'message' => 'My Images password created.']);
} catch (Throwable $error) { myImagesHandleError($error); }
