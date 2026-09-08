<?php
header('Content-Type: application/json');
require_once('../config/database.php');
require_once('../middleware/verify_token.php');
require_once('../middleware/authorize.php');
require_once('commission_helpers.php');
$token=verifyUserToken();
checkRole($token,['super_admin','admin','user','staff']);
if(!commissionEnsureSchema($conn)){ http_response_code(500); echo json_encode(['status'=>false,'message'=>'Could not prepare commission feature']); exit; }
$role=$token['data']['role']??'';
$salonId=(int)($token['data']['salon_id']??0);
if($role==='super_admin' && isset($_GET['salon_id']) && $_GET['salon_id']!=='') $salonId=(int)$_GET['salon_id'];
if($salonId<=0){ http_response_code(400); echo json_encode(['status'=>false,'message'=>'Please select a salon first']); exit; }
$month=trim($_GET['month']??''); $staffId=(int)($_GET['staff_id']??0); $status=strtoupper(trim($_GET['status']??'')); $source=strtoupper(trim($_GET['source_type']??''));
if($role==='staff'){
  $uid=(int)($token['data']['user_id']??0);
  $sr=mysqli_query($conn,"SELECT id FROM staff WHERE user_id=$uid AND salon_id=$salonId LIMIT 1");
  $staffId=$sr&&mysqli_num_rows($sr)?(int)mysqli_fetch_assoc($sr)['id']:0;
  if($staffId<=0){ http_response_code(403); echo json_encode(['status'=>false,'message'=>'Staff account is not linked to a staff member']); exit; }
}
$where="WHERE sc.salon_id=$salonId";
if($staffId>0) $where.=" AND sc.staff_id=$staffId";
if(preg_match('/^\d{4}-\d{2}$/',$month)) $where.=" AND DATE_FORMAT(sc.sale_date,'%Y-%m')='".mysqli_real_escape_string($conn,$month)."'";
if(in_array($status,['PENDING','PAID','CANCELLED'],true)) $where.=" AND sc.status='$status'";
if(in_array($source,['PRODUCT','SERVICE'],true)) $where.=" AND sc.source_type='$source'";
$sql="SELECT sc.*, s.staff_name, s.role AS staff_role,
       CASE WHEN sc.source_type='PRODUCT' THEN (SELECT p.name FROM retail_sale_items rsi INNER JOIN products p ON p.id=rsi.product_id WHERE rsi.id=sc.source_item_id LIMIT 1)
            WHEN sc.source_type='SERVICE' THEN (SELECT ii.service_name FROM invoice_items ii WHERE ii.id=sc.source_item_id LIMIT 1) ELSE '' END AS source_name
       FROM staff_commissions sc INNER JOIN staff s ON s.id=sc.staff_id $where ORDER BY sc.sale_date DESC, sc.id DESC";
$r=mysqli_query($conn,$sql); if(!$r){http_response_code(500);echo json_encode(['status'=>false,'message'=>mysqli_error($conn)]);exit;}
$data=[]; $summary=['base'=>0,'commission'=>0,'pending'=>0,'paid'=>0,'count'=>0];
while($row=mysqli_fetch_assoc($r)){
  foreach(['base_amount','commission_percent','commission_amount'] as $k) $row[$k]=(float)$row[$k];
  $row['real_id']=(int)$row['id']; $data[]=$row; $summary['base']+=$row['base_amount']; $summary['commission']+=$row['commission_amount']; $summary['count']++;
  if($row['status']==='PENDING')$summary['pending']+=$row['commission_amount']; elseif($row['status']==='PAID')$summary['paid']+=$row['commission_amount'];
}
$staff=[]; $sr=mysqli_query($conn,"SELECT id,staff_name,commission_percent FROM staff WHERE salon_id=$salonId ORDER BY staff_name ASC"); if($sr) while($x=mysqli_fetch_assoc($sr)){ $x['id']=(int)$x['id'];$x['commission_percent']=(float)$x['commission_percent'];$staff[]=$x; }
echo json_encode(['status'=>true,'data'=>$data,'summary'=>$summary,'staff'=>$staff]);
?>
