
<?php

header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With");
header("Content-Type: application/json; charset=UTF-8");

require_once '../config/database.php';
require_once __DIR__ . '/../error_log_config.php';

/*
|--------------------------------------------------------------------------
| OPTIONS request
|--------------------------------------------------------------------------
*/

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

/*
|--------------------------------------------------------------------------
| JSON response
|--------------------------------------------------------------------------
*/

function sendResponse(int $statusCode, array $data): void
{
    http_response_code($statusCode);

    echo json_encode(
        $data,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
    );

    exit();
}

/*
|--------------------------------------------------------------------------
| Normalize phone number
|--------------------------------------------------------------------------
*/

function normalizePhone(string $phone): string
{
    return preg_replace('/\D+/', '', trim($phone));
}

/*
|--------------------------------------------------------------------------
| Normalize email
|--------------------------------------------------------------------------
*/

function normalizeEmail(string $email): string
{
    return strtolower(trim($email));
}

/*
|--------------------------------------------------------------------------
| Generate contact fingerprint
|--------------------------------------------------------------------------
|
| Same phone numbers + same emails = same contact.
| For contacts without phone/email, use name + organization.
|
*/

function generateContactKey(array $contact): string
{
    $phones = [];

    foreach (($contact['phoneNumbers'] ?? []) as $phone) {

        $normalized = normalizePhone((string)$phone);

        if ($normalized !== '') {
            $phones[] = $normalized;
        }
    }

    $emails = [];

    foreach (($contact['emails'] ?? []) as $email) {

        $normalized = normalizeEmail((string)$email);

        if ($normalized !== '') {
            $emails[] = $normalized;
        }
    }

    $phones = array_values(array_unique($phones));
    $emails = array_values(array_unique($emails));

    sort($phones);
    sort($emails);

    if (!empty($phones) || !empty($emails)) {

        $rawKey =
            'p:' . implode(',', $phones) .
            '|e:' . implode(',', $emails);

    } else {

        $name = strtolower(trim((string)($contact['name'] ?? '')));

        $organization = strtolower(
            trim((string)($contact['organization'] ?? ''))
        );

        $rawKey = 'n:' . $name . '|o:' . $organization;
    }

    return hash('sha256', $rawKey);
}

/*
|--------------------------------------------------------------------------
| Normalize contact data
|--------------------------------------------------------------------------
*/

function normalizeContact(array $contact): array
{
    $phoneNumbers = [];

    foreach (($contact['phoneNumbers'] ?? []) as $phone) {

        $phone = trim((string)$phone);

        if ($phone !== '') {
            $phoneNumbers[] = $phone;
        }
    }

    $emails = [];

    foreach (($contact['emails'] ?? []) as $email) {

        $email = trim((string)$email);

        if ($email !== '') {
            $emails[] = $email;
        }
    }

    $phoneNumbers = array_values(array_unique($phoneNumbers));
    $emails = array_values(array_unique($emails));

    return [
        'name' => trim((string)($contact['name'] ?? '')),
        'phoneNumbers' => $phoneNumbers,
        'emails' => $emails,
        'organization' => trim(
            (string)($contact['organization'] ?? '')
        )
    ];
}

/*
|--------------------------------------------------------------------------
| Main API
|--------------------------------------------------------------------------
*/

try {

    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {

        sendResponse(405, [
            'success' => false,
            'message' => 'Only POST method is allowed.'
        ]);
    }

    /*
    |--------------------------------------------------------------------------
    | Read request body
    |--------------------------------------------------------------------------
    */

    $input = json_decode(
        file_get_contents('php://input'),
        true
    );

    if (!is_array($input)) {

        sendResponse(400, [
            'success' => false,
            'message' => 'Invalid JSON request.'
        ]);
    }

    $userId = trim((string)($input['userId'] ?? ''));

    $contacts = $input['contacts'] ?? null;

    if ($userId === '') {

        sendResponse(400, [
            'success' => false,
            'message' => 'User ID is required.'
        ]);
    }

    if (!is_array($contacts)) {

        sendResponse(400, [
            'success' => false,
            'message' => 'Contacts must be an array.'
        ]);
    }

    /*
    |--------------------------------------------------------------------------
    | Request size validation
    |--------------------------------------------------------------------------
    */

    if (count($contacts) > 100) {

        sendResponse(400, [
            'success' => false,
            'message' => 'Maximum 100 contacts allowed per request.'
        ]);
    }

    /*
    |--------------------------------------------------------------------------
    | Database connection
    |--------------------------------------------------------------------------
    */

    $db = Database::getInstance();

    /*
    |--------------------------------------------------------------------------
    | Prepared insert/update query
    |--------------------------------------------------------------------------
    */

    $sql = "
        INSERT INTO contact_backups
        (
            user_id,
            contact_key,
            name,
            phone_numbers,
            emails,
            organization
        )
        VALUES (?, ?, ?, ?, ?, ?)

        ON DUPLICATE KEY UPDATE

            name = VALUES(name),
            phone_numbers = VALUES(phone_numbers),
            emails = VALUES(emails),
            organization = VALUES(organization)
    ";

    $stmt = $db->prepare($sql);

    /*
    |--------------------------------------------------------------------------
    | Counters
    |--------------------------------------------------------------------------
    */

    $processed = 0;
    $invalid = 0;
    $duplicateInRequest = 0;
    $requestKeys = [];

    $inserted = 0;
    $updated = 0;

    /*
    |--------------------------------------------------------------------------
    | Transaction
    |--------------------------------------------------------------------------
    */

    $db->beginTransaction();

    foreach ($contacts as $contact) {

        if (!is_array($contact)) {
            $invalid++;
            continue;
        }

        $contact = normalizeContact($contact);

        /*
        | Skip completely empty contacts
        */

        if (
            $contact['name'] === '' &&
            empty($contact['phoneNumbers']) &&
            empty($contact['emails'])
        ) {
            $invalid++;
            continue;
        }

        /*
        | Generate unique fingerprint
        */

        $contactKey = generateContactKey($contact);

        /*
        | Detect duplicate inside current request
        */

        if (isset($requestKeys[$contactKey])) {
            $duplicateInRequest++;
            continue;
        }

        $requestKeys[$contactKey] = true;

        /*
        | Check whether contact already exists
        */

        $checkStmt = $db->prepare("
            SELECT id
            FROM contact_backups
            WHERE user_id = ?
              AND contact_key = ?
            LIMIT 1
        ");

        $checkStmt->execute([
            $userId,
            $contactKey
        ]);

        $exists = $checkStmt->fetchColumn();

        /*
        | Insert or update
        */

        $stmt->execute([
            $userId,
            $contactKey,
            $contact['name'],
            json_encode(
                $contact['phoneNumbers'],
                JSON_UNESCAPED_UNICODE
            ),
            json_encode(
                $contact['emails'],
                JSON_UNESCAPED_UNICODE
            ),
            $contact['organization']
        ]);

        if ($exists) {
            $updated++;
        } else {
            $inserted++;
        }

        $processed++;
    }

    /*
    |--------------------------------------------------------------------------
    | Total contacts for user
    |--------------------------------------------------------------------------
    */

    $totalStmt = $db->prepare("
        SELECT COUNT(*)
        FROM contact_backups
        WHERE user_id = ?
    ");

    $totalStmt->execute([$userId]);

    $total = (int)$totalStmt->fetchColumn();

    /*
    |--------------------------------------------------------------------------
    | Commit transaction
    |--------------------------------------------------------------------------
    */

    $db->commit();

    sendResponse(200, [
        'success' => true,

        'message' => 'Contacts synced successfully.',

        'statistics' => [
            'received' => count($contacts),
            'processed' => $processed,
            'inserted' => $inserted,
            'updated' => $updated,
            'duplicateInRequest' => $duplicateInRequest,
            'invalid' => $invalid,
            'totalInDatabase' => $total
        ]
    ]);

} catch (Throwable $e) {

    if (
        isset($db) &&
        $db instanceof PDO &&
        $db->inTransaction()
    ) {
        $db->rollBack();
    }

    error_log(
        '[Contact Sync API] ' . $e->getMessage()
    );

    sendResponse(500, [
        'success' => false,
        'message' => 'Contact backup failed. Please try again.'
    ]);
}
