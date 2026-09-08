<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("membership_helpers.php");
$decodedToken=verifyUserToken(); checkRole($decodedToken,["super_admin","admin"]);
$data=json_decode(file_get_contents("php://input"),true) ?: []; membership_ensure_table($conn);
$id=(int)($data['id']??0); $salonId=membership_salon_id($decodedToken,$data); if($id<=0||$salonId<=0){http_response_code(400);echo json_encode(["status"=>false,"message"=>"Invalid membership or salon"]);exit;}
$name=trim((string)($data['name']??'')); if($name===''){http_response_code(422);echo json_encode(["status"=>false,"message"=>"Membership name is required"]);exit;}
$name=mysqli_real_escape_string($conn,$name); $weekday=membership_num($data['weekday_discount']??0); $weekend=membership_num($data['weekend_discount']??0); $duration=max(0,(int)($data['duration_days']??0)); $amount=membership_num($data['amount']??0); $initial=membership_num($data['initial_points']??0); $pointValue=membership_num($data['point_value']??0); $pointDuration=max(0,(int)($data['point_duration_days']??0)); $max=membership_num($data['max_discount']??0); $min=membership_num($data['min_bill_amount']??0); $interval=max(0,(int)($data['interval_days']??0)); $type=mysqli_real_escape_string($conn,(string)($data['membership_type']??'Paid')); $discountType=mysqli_real_escape_string($conn,(string)($data['discount_type']??'Percentage')); $status=!empty($data['status'])?1:0;
$sql="UPDATE memberships SET name='$name',weekday_discount=$weekday,weekend_discount=$weekend,duration_days=$duration,amount=$amount,initial_points=$initial,point_value=$pointValue,point_duration_days=$pointDuration,max_discount=$max,min_bill_amount=$min,interval_days=$interval,membership_type='$type',discount_type='$discountType',status=$status WHERE id=$id AND salon_id=".(int)$salonId;
if(!mysqli_query($conn,$sql)){http_response_code(500);echo json_encode(["status"=>false,"message"=>mysqli_error($conn)]);exit;} echo json_encode(["status"=>true,"message"=>"Membership updated"]);
?>