<?php
header('Content-Type: application/json');
require_once('../config/database.php');
require_once('../middleware/verify_token.php');
require_once('../middleware/authorize.php');
require_once('staff_salary_helpers.php');
require_once('commission_helpers.php');
commissionEnsureSchema($conn);

$token = salaryAuth($conn);
$salonId = salarySalonId($token, $_GET['salon_id'] ?? null);
$month = trim($_GET['month'] ?? '');
$search = trim($_GET['search'] ?? '');
$status = strtoupper(trim($_GET['status'] ?? ''));
$id = (int)($_GET['id'] ?? 0);
$staffId = (int)($_GET['staff_id'] ?? 0);

$sql = "SELECT ss.*, s.staff_name, s.role AS staff_role, s.email, s.phone, sa.salon_name
        FROM staff_salaries ss
        INNER JOIN staff s ON s.id=ss.staff_id
        LEFT JOIN salons sa ON sa.id=ss.salon_id WHERE 1=1";
if($salonId > 0) $sql .= " AND ss.salon_id=".(int)$salonId;
if($month !== '' && preg_match('/^\\d{4}-\\d{2}$/', $month)) $sql .= " AND DATE_FORMAT(ss.salary_month,'%Y-%m')='".mysqli_real_escape_string($conn,$month)."'";
if($search !== ''){
    $q = mysqli_real_escape_string($conn,$search);
    $sql .= " AND (s.staff_name LIKE '%$q%' OR s.email LIKE '%$q%')";
}
if(in_array($status,['DRAFT','PAID'],true)) $sql .= " AND ss.status='$status'";
if($id > 0) $sql .= " AND ss.id=$id";
if($staffId > 0) $sql .= " AND ss.staff_id=$staffId";
$sql .= ' ORDER BY ss.salary_month DESC, ss.id DESC';
if($staffId > 0 && $id <= 0) $sql .= ' LIMIT 1';
$res = mysqli_query($conn,$sql);
if(!$res){ http_response_code(500); echo json_encode(['status'=>false,'message'=>mysqli_error($conn)]); exit; }
$data=[]; $summary=['gross'=>0,'deductions'=>0,'net'=>0,'count'=>0];
while($r=mysqli_fetch_assoc($res)){
    $r['real_id']=(int)$r['id'];
    $r['salon_name'] = $r['salon_name'] ?? '';
    foreach(['commission_earnings','working_days','basic_salary','hra','transport_allowance','other_allowance','bonus','overtime_hours','overtime_rate','paid_leave_days','unpaid_leave_days','half_days','absent_days','pf_deduction','esi_deduction','tds_deduction','advance_deduction','other_deduction','leave_deduction','half_day_deduction','absent_deduction','gross_salary','total_deductions','net_salary'] as $k) $r[$k]=(float)$r[$k];
    $data[]=$r;
    $summary['gross']+=(float)$r['gross_salary']; $summary['deductions']+=(float)$r['total_deductions']; $summary['net']+=(float)$r['net_salary']; $summary['count']++;
}
echo json_encode(['status'=>true,'data'=>$data,'summary'=>$summary]);
?>
