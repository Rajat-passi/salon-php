<?php
header('Content-Type: application/json');
require_once('../config/database.php');
require_once('../middleware/verify_token.php');
require_once('../middleware/authorize.php');
require_once('commission_helpers.php');
$token=verifyUserToken(); checkRole($token,['super_admin','admin']);
if(!commissionEnsureSchema($conn)){http_response_code(500);echo json_encode(['status'=>false,'message'=>'Could not prepare commission feature']);exit;}
$input=json_decode(file_get_contents('php://input'),true)?:[]; $id=(int)($input['id']??0); $salonId=(int)($token['data']['salon_id']??0); if(($token['data']['role']??'')==='super_admin' && !empty($input['salon_id']))$salonId=(int)$input['salon_id'];
if($id<=0||$salonId<=0){http_response_code(400);echo json_encode(['status'=>false,'message'=>'Valid commission and salon are required']);exit;}
$now=date('Y-m-d H:i:s'); $ok=mysqli_query($conn,"UPDATE staff_commissions SET status='PAID',paid_at='$now' WHERE id=$id AND salon_id=$salonId AND status='PENDING'"); if(!$ok){http_response_code(500);echo json_encode(['status'=>false,'message'=>mysqli_error($conn)]);exit;}
if(mysqli_affected_rows($conn)<1){http_response_code(404);echo json_encode(['status'=>false,'message'=>'Commission not found or already paid']);exit;}
echo json_encode(['status'=>true,'message'=>'Commission marked as paid']);
?>
