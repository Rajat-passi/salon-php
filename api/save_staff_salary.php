<?php
header('Content-Type: application/json');
require_once('../config/database.php');
require_once('../middleware/verify_token.php');
require_once('../middleware/authorize.php');
require_once('staff_salary_helpers.php');
require_once('commission_helpers.php');

$token = salaryAuth($conn);
$input = json_decode(file_get_contents('php://input'), true);
if(!is_array($input)){ http_response_code(400); echo json_encode(['status'=>false,'message'=>'Invalid request']); exit; }
$salonId = salarySalonId($token, $input['salon_id'] ?? null);
if($salonId <= 0){ http_response_code(400); echo json_encode(['status'=>false,'message'=>'Please select a salon/branch first']); exit; }
$staffId=(int)($input['staff_id']??0); $month=trim($input['salary_month']??'');
if(!commissionEnsureSchema($conn)){ http_response_code(500); echo json_encode(['status'=>false,'message'=>'Could not prepare commission feature']); exit; }
if($staffId<=0 || !preg_match('/^\\d{4}-\\d{2}$/',$month)){ http_response_code(400); echo json_encode(['status'=>false,'message'=>'Staff and salary month are required']); exit; }
$monthDate=$month.'-01';
$staffRes=mysqli_query($conn,"SELECT id FROM staff WHERE id=$staffId AND salon_id=".(int)$salonId." LIMIT 1");
if(!$staffRes || mysqli_num_rows($staffRes)===0){ http_response_code(404); echo json_encode(['status'=>false,'message'=>'Staff member not found in selected salon']); exit; }

$fields=['working_days','basic_salary','hra','transport_allowance','other_allowance','bonus','overtime_hours','overtime_rate','paid_leave_days','unpaid_leave_days','half_days','absent_days','pf_deduction','esi_deduction','tds_deduction','advance_deduction','other_deduction'];
$d=[]; foreach($fields as $f) $d[$f]=salaryNum($input[$f]??0);
if($d['working_days']<=0){ $d['working_days']=(float)date('t',strtotime($monthDate)); }
$d['commission_earnings']=commissionMonthTotal($conn,$staffId,$salonId,$month);
$calc=salaryCalculate($d);
$note=mysqli_real_escape_string($conn, trim((string)($input['note']??'')));
$paymentMethod=mysqli_real_escape_string($conn, trim((string)($input['payment_method']??'')));
$status=in_array(strtoupper($input['status']??'DRAFT'),['DRAFT','PAID'],true)?strtoupper($input['status']):'DRAFT';
$paymentDate=trim((string)($input['payment_date']??'')); $paymentDateVal=($status==='PAID' && preg_match('/^\\d{4}-\\d{2}-\\d{2}$/',$paymentDate))?"'".mysqli_real_escape_string($conn,$paymentDate)."'":"NULL";
$createdBy=(int)($token['data']['user_id']??0);
$id=(int)($input['id']??0);

$values = "".(int)$salonId.", $staffId, '".mysqli_real_escape_string($conn,$monthDate)."', {$d['commission_earnings']}, {$d['working_days']}, {$d['basic_salary']}, {$d['hra']}, {$d['transport_allowance']}, {$d['other_allowance']}, {$d['bonus']}, {$d['overtime_hours']}, {$d['overtime_rate']}, {$d['paid_leave_days']}, {$d['unpaid_leave_days']}, {$d['half_days']}, {$d['absent_days']}, {$d['pf_deduction']}, {$d['esi_deduction']}, {$d['tds_deduction']}, {$d['advance_deduction']}, {$d['other_deduction']}, {$calc['leaveDed']}, {$calc['halfDed']}, {$calc['absentDed']}, {$calc['gross']}, {$calc['ded']}, {$calc['net']}, '$status', $paymentDateVal, ".($paymentMethod!==''?"'$paymentMethod'":"NULL").", ".($note!==''?"'$note'":"NULL").", $createdBy";

if($id>0){
    $sql="UPDATE staff_salaries SET staff_id=$staffId,salary_month='".mysqli_real_escape_string($conn,$monthDate)."',commission_earnings={$d['commission_earnings']},working_days={$d['working_days']},basic_salary={$d['basic_salary']},hra={$d['hra']},transport_allowance={$d['transport_allowance']},other_allowance={$d['other_allowance']},bonus={$d['bonus']},overtime_hours={$d['overtime_hours']},overtime_rate={$d['overtime_rate']},paid_leave_days={$d['paid_leave_days']},unpaid_leave_days={$d['unpaid_leave_days']},half_days={$d['half_days']},absent_days={$d['absent_days']},pf_deduction={$d['pf_deduction']},esi_deduction={$d['esi_deduction']},tds_deduction={$d['tds_deduction']},advance_deduction={$d['advance_deduction']},other_deduction={$d['other_deduction']},leave_deduction={$calc['leaveDed']},half_day_deduction={$calc['halfDed']},absent_deduction={$calc['absentDed']},gross_salary={$calc['gross']},total_deductions={$calc['ded']},net_salary={$calc['net']},status='$status',payment_date=$paymentDateVal,payment_method=".($paymentMethod!==''?"'$paymentMethod'":"NULL").",note=".($note!==''?"'$note'":"NULL")." WHERE id=$id AND salon_id=".(int)$salonId;
}else{
    $sql="INSERT INTO staff_salaries (salon_id,staff_id,salary_month,commission_earnings,working_days,basic_salary,hra,transport_allowance,other_allowance,bonus,overtime_hours,overtime_rate,paid_leave_days,unpaid_leave_days,half_days,absent_days,pf_deduction,esi_deduction,tds_deduction,advance_deduction,other_deduction,leave_deduction,half_day_deduction,absent_deduction,gross_salary,total_deductions,net_salary,status,payment_date,payment_method,note,created_by) VALUES ($values) ON DUPLICATE KEY UPDATE working_days=VALUES(working_days),basic_salary=VALUES(basic_salary),hra=VALUES(hra),transport_allowance=VALUES(transport_allowance),other_allowance=VALUES(other_allowance),bonus=VALUES(bonus),overtime_hours=VALUES(overtime_hours),overtime_rate=VALUES(overtime_rate),paid_leave_days=VALUES(paid_leave_days),unpaid_leave_days=VALUES(unpaid_leave_days),half_days=VALUES(half_days),absent_days=VALUES(absent_days),pf_deduction=VALUES(pf_deduction),esi_deduction=VALUES(esi_deduction),tds_deduction=VALUES(tds_deduction),advance_deduction=VALUES(advance_deduction),other_deduction=VALUES(other_deduction),commission_earnings=VALUES(commission_earnings),leave_deduction=VALUES(leave_deduction),half_day_deduction=VALUES(half_day_deduction),absent_deduction=VALUES(absent_deduction),gross_salary=VALUES(gross_salary),total_deductions=VALUES(total_deductions),net_salary=VALUES(net_salary),status=VALUES(status),payment_date=VALUES(payment_date),payment_method=VALUES(payment_method),note=VALUES(note)";
}
if(!mysqli_query($conn,$sql)){ http_response_code(500); echo json_encode(['status'=>false,'message'=>mysqli_error($conn)]); exit; }
echo json_encode(['status'=>true,'message'=>$status==='PAID'?'Salary saved and marked paid':'Salary saved successfully','id'=>$id?:mysqli_insert_id($conn),'calculation'=>$calc]);
?>
