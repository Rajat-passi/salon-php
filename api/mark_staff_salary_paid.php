<?php
header('Content-Type: application/json');
require_once('../config/database.php'); require_once('../middleware/verify_token.php'); require_once('../middleware/authorize.php'); require_once('staff_salary_helpers.php'); require_once('commission_helpers.php');
$token=salaryAuth($conn); $input=json_decode(file_get_contents('php://input'),true); $id=(int)($input['id']??0); $salonId=salarySalonId($token,$input['salon_id']??null);
if($id<=0 || $salonId<=0){http_response_code(400);echo json_encode(['status'=>false,'message'=>'Valid salary and salon are required']);exit;}
$date=trim((string)($input['payment_date']??date('Y-m-d'))); $method=trim((string)($input['payment_method']??'CASH'));
if(!preg_match('/^\\d{4}-\\d{2}-\\d{2}$/',$date)) $date=date('Y-m-d');
$method=mysqli_real_escape_string($conn,$method);
$sql="UPDATE staff_salaries SET status='PAID',payment_date='".mysqli_real_escape_string($conn,$date)."',payment_method='$method' WHERE id=$id AND salon_id=".(int)$salonId;
if(!mysqli_query($conn,$sql)){http_response_code(500);echo json_encode(['status'=>false,'message'=>mysqli_error($conn)]);exit;}
$salaryRes=mysqli_query($conn,"SELECT staff_id, DATE_FORMAT(salary_month,'%Y-%m') AS salary_month FROM staff_salaries WHERE id=$id AND salon_id=".(int)$salonId." LIMIT 1");
if($salaryRes && mysqli_num_rows($salaryRes)>0){ $sr=mysqli_fetch_assoc($salaryRes); commissionMarkMonthPaid($conn,(int)$sr['staff_id'],(int)$salonId,$sr['salary_month'],$id,date('Y-m-d H:i:s')); }
echo json_encode(['status'=>true,'message'=>'Salary marked as paid and commission records marked as paid']);
?>
