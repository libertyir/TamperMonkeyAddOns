<?php
// PHP 8+ / PDO ingestion endpoint. Configure DB_DSN, DB_USER, DB_PASSWORD.
// Optional AUTH_TOKEN environment variable. Create aih_events table with the schema
// in the Cloudflare example (use an equivalent SQL dialect for your database).
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Authorization, Content-Type');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
function respond(int $status, array $body): never {
    http_response_code($status); echo json_encode($body, JSON_UNESCAPED_SLASHES); exit;
}
$token = getenv('AUTH_TOKEN') ?: '';
if ($token !== '') {
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    $auth = $headers['Authorization'] ?? $headers['authorization'] ?? '';
    if (!hash_equals('Bearer ' . $token, $auth)) respond(401, ['success'=>false,'message'=>'Unauthorized']);
}
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($_SERVER['REQUEST_METHOD'] === 'GET' && str_ends_with($path, '/health'))
    respond(200, ['success'=>true,'service'=>'AIH ingest','version'=>1]);
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !str_ends_with($path, '/ingest'))
    respond(404, ['success'=>false,'message'=>'Not found']);
$raw = file_get_contents('php://input');
if (strlen($raw) > 2097152) respond(413, ['success'=>false,'message'=>'Payload too large']);
$body = json_decode($raw, true);
if (!is_array($body) || !is_string($body['clientId'] ?? null) || !is_array($body['records'] ?? null) || count($body['records']) > 100)
    respond(400, ['success'=>false,'message'=>'Invalid batch']);
try {
    $pdo = new PDO(getenv('DB_DSN'), getenv('DB_USER') ?: '', getenv('DB_PASSWORD') ?: '', [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $stmt = $pdo->prepare('INSERT INTO aih_events(event_id,client_id,store_name,record_id,operation,payload,created_at) VALUES(:event,:client,:store,:record,:operation,:payload,:created) ON CONFLICT(event_id) DO NOTHING');
    $ack = [];
    foreach ($body['records'] as $item) {
        if (!is_array($item) || !is_string($item['eventId'] ?? null) || ($item['clientId'] ?? null) !== $body['clientId'] ||
            !in_array($item['store'] ?? '', ['websites','results','executions'], true) ||
            !in_array($item['operation'] ?? '', ['upsert','delete'], true) || !is_string($item['recordId'] ?? null)) continue;
        $stmt->execute([':event'=>$item['eventId'],':client'=>$body['clientId'],':store'=>$item['store'],':record'=>$item['recordId'],
            ':operation'=>$item['operation'],':payload'=>isset($item['data']) ? json_encode($item['data']) : null,
            ':created'=>$item['createdAt'] ?? gmdate('c')]);
        $ack[] = $item['eventId'];
    }
    respond(200, ['success'=>true,'acknowledged'=>$ack]);
} catch (Throwable $e) { error_log('AIH ingest failed: ' . $e->getMessage()); respond(500,['success'=>false,'message'=>'Ingestion failed']); }
