<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("staff_salary_helpers.php");
include("commission_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

function ensureStaffLoginColumns(mysqli $conn): bool {
    $columns = [];
    $result = mysqli_query($conn, "SHOW COLUMNS FROM staff");
    if (!$result) return false;
    while ($row = mysqli_fetch_assoc($result)) $columns[strtolower($row['Field'])] = true;
    if (!isset($columns['username'])) {
        if (!mysqli_query($conn, "ALTER TABLE staff ADD COLUMN username VARCHAR(100) NULL AFTER salon_id")) return false;
    }
    if (!isset($columns['commission_percent'])) {
        if (!mysqli_query($conn, "ALTER TABLE staff ADD COLUMN commission_percent DECIMAL(5,2) NOT NULL DEFAULT 0")) return false;
    }
    if (!isset($columns['password'])) {
        if (!mysqli_query($conn, "ALTER TABLE staff ADD COLUMN password VARCHAR(255) NULL AFTER username")) return false;
    }
    return true;
}

if (!ensureStaffLoginColumns($conn)) {
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Could not prepare staff login fields. Please run the staff login migration."]);
    exit;
}

$data = json_decode(file_get_contents("php://input"), true);
if (!is_array($data)) $data = [];

$id              = (int)($data['id'] ?? 0);
$staffName       = trim((string)($data['staff_name'] ?? ''));
$email           = trim((string)($data['email'] ?? ''));
$phone           = trim((string)($data['phone'] ?? ''));
$role            = trim((string)($data['role'] ?? ''));
$workingHours    = trim((string)($data['working_hours'] ?? ''));
$weekOff         = trim((string)($data['week_off'] ?? ''));
$reportingManager= trim((string)($data['reporting_manager'] ?? ''));
$commissionPercent = is_numeric($data['commission_percent'] ?? null) ? (float)$data['commission_percent'] : 0.0;
$status          = trim((string)($data['status'] ?? 'Active'));
$username        = trim((string)($data['username'] ?? ''));
$newPassword     = (string)($data['password'] ?? '');
$salaryId        = (int)($data['salary_id'] ?? 0);
$salaryMonth     = trim((string)($data['salary_month'] ?? ''));
$salaryFields = ['working_days','basic_salary','hra','transport_allowance','other_allowance','bonus','overtime_hours','overtime_rate','paid_leave_days','unpaid_leave_days','half_days','absent_days','pf_deduction','esi_deduction','tds_deduction','advance_deduction','other_deduction'];
$salaryData = [];
foreach ($salaryFields as $sf) $salaryData[$sf] = salaryNum($data[$sf] ?? 0);

if (!$id || $staffName === '' || $email === '' || $phone === '' || $role === '' || $workingHours === '' || $weekOff === '' || $reportingManager === '' || $status === '' || $username === '') {
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "All staff fields except the optional new password are required"]);
    exit;
}

if (!preg_match('/^[A-Za-z\s]+$/', $staffName)) { echo json_encode(["status"=>false,"message"=>"Staff Name must contain only English letters"]); exit; }
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { echo json_encode(["status"=>false,"message"=>"Invalid email format"]); exit; }
if (!preg_match('/^[0-9]{10}$/', $phone)) { echo json_encode(["status"=>false,"message"=>"Phone number must contain exactly 10 digits"]); exit; }
if (!preg_match('/^[A-Za-z\s]+$/', $role)) { echo json_encode(["status"=>false,"message"=>"Role must contain only English letters"]); exit; }
if (!preg_match('/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/', $workingHours)) { echo json_encode(["status"=>false,"message"=>"Working Hours must be in HH:MM format (e.g. 12:00)"]); exit; }
if (!preg_match('/^[A-Za-z\s]+$/', $weekOff)) { echo json_encode(["status"=>false,"message"=>"Week-Off must contain only English letters"]); exit; }
if ($commissionPercent < 0 || $commissionPercent > 100) { echo json_encode(["status"=>false,"message"=>"Commission % must be between 0 and 100"]); exit; }
if (!preg_match('/^[A-Za-z\s]+$/', $reportingManager)) { echo json_encode(["status"=>false,"message"=>"R. M must contain only English letters"]); exit; }
if (!in_array($status, ['Active','Inactive'], true)) { echo json_encode(["status"=>false,"message"=>"Invalid staff status"]); exit; }
if (!preg_match('/^[A-Za-z0-9_.-]{3,100}$/', $username)) { echo json_encode(["status"=>false,"message"=>"Invalid username format"]); exit; }
if ($newPassword !== '' && strlen($newPassword) < 8) { echo json_encode(["status"=>false,"message"=>"New password must be at least 8 characters"]); exit; }

$salonId = (int)($decodedToken['data']['salon_id'] ?? 0);
if (!$salonId) {
    http_response_code(400);
    echo json_encode(["status"=>false,"message"=>"Please select a salon/branch before editing staff."]);
    exit;
}

// Locate staff in the active salon and get its linked login account.
$stmt = mysqli_prepare($conn, "SELECT id, user_id, week_off FROM staff WHERE id = ? AND salon_id = ? LIMIT 1");
mysqli_stmt_bind_param($stmt, "ii", $id, $salonId);
mysqli_stmt_execute($stmt);
$res = mysqli_stmt_get_result($stmt);
$existing = $res ? mysqli_fetch_assoc($res) : null;
mysqli_stmt_close($stmt);
if (!$existing) {
    http_response_code(404);
    echo json_encode(["status"=>false,"message"=>"Staff not found"]);
    exit;
}
$userId = (int)($existing['user_id'] ?? 0);

if (!salaryEnsureTables($conn)) { http_response_code(500); echo json_encode(["status"=>false,"message"=>"Could not prepare staff salary table"]); exit; }
if (!commissionEnsureSchema($conn)) { http_response_code(500); echo json_encode(["status"=>false,"message"=>"Could not prepare staff commission feature"]); exit; }

mysqli_begin_transaction($conn);
try {
    // Username/email uniqueness, excluding this staff's own account.
    if ($userId > 0) {
        $stmt = mysqli_prepare($conn, "SELECT id FROM users WHERE (username = ? OR email = ?) AND id <> ? LIMIT 1");
        mysqli_stmt_bind_param($stmt, "ssi", $username, $email, $userId);
    } else {
        $stmt = mysqli_prepare($conn, "SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1");
        mysqli_stmt_bind_param($stmt, "ss", $username, $email);
    }
    mysqli_stmt_execute($stmt);
    $dup = mysqli_stmt_get_result($stmt);
    if ($dup && mysqli_num_rows($dup) > 0) { mysqli_stmt_close($stmt); throw new Exception("Username or email already exists"); }
    mysqli_stmt_close($stmt);

    $stmt = mysqli_prepare($conn, "SELECT id FROM staff WHERE username = ? AND salon_id = ? AND id <> ? LIMIT 1");
    mysqli_stmt_bind_param($stmt, "sii", $username, $salonId, $id);
    mysqli_stmt_execute($stmt);
    $dupStaff = mysqli_stmt_get_result($stmt);
    if ($dupStaff && mysqli_num_rows($dupStaff) > 0) { mysqli_stmt_close($stmt); throw new Exception("Username already exists for this salon"); }
    mysqli_stmt_close($stmt);

    $stmt = mysqli_prepare($conn, "UPDATE staff SET staff_name=?, email=?, phone=?, role=?, working_hours=?, week_off=?, reporting_manager=?, commission_percent=?, status=?, username=? WHERE id=? AND salon_id=?");
    mysqli_stmt_bind_param($stmt, "sssssssdssii", $staffName, $email, $phone, $role, $workingHours, $weekOff, $reportingManager, $commissionPercent, $status, $username, $id, $salonId);
    if (!mysqli_stmt_execute($stmt)) throw new Exception("Could not update staff record");
    mysqli_stmt_close($stmt);

    if ($userId > 0) {
        if ($newPassword !== '') {
            $hash = password_hash($newPassword, PASSWORD_DEFAULT);
            $stmt = mysqli_prepare($conn, "UPDATE users SET username=?, email=?, password=?, role='staff', salon_id=? WHERE id=?");
            mysqli_stmt_bind_param($stmt, "sssii", $username, $email, $hash, $salonId, $userId);
        } else {
            $stmt = mysqli_prepare($conn, "UPDATE users SET username=?, email=?, role='staff', salon_id=? WHERE id=?");
            mysqli_stmt_bind_param($stmt, "ssii", $username, $email, $salonId, $userId);
        }
        if (!mysqli_stmt_execute($stmt)) throw new Exception("Could not update staff login account");
        mysqli_stmt_close($stmt);
    } else {
        // Legacy staff without a linked users row: create a login only when
        // the admin supplied a new password.
        if ($newPassword === '') throw new Exception("This staff has no login account. Enter a new password to create one.");
        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $stmt = mysqli_prepare($conn, "INSERT INTO users (username, email, password, role, salon_id) VALUES (?, ?, ?, 'staff', ?)");
        mysqli_stmt_bind_param($stmt, "sssi", $username, $email, $hash, $salonId);
        if (!mysqli_stmt_execute($stmt)) throw new Exception("Could not create staff login account");
        $newUserId = mysqli_insert_id($conn);
        mysqli_stmt_close($stmt);
        $stmt = mysqli_prepare($conn, "UPDATE staff SET user_id=?, password=? WHERE id=? AND salon_id=?");
        mysqli_stmt_bind_param($stmt, "isii", $newUserId, $hash, $id, $salonId);
        if (!mysqli_stmt_execute($stmt)) throw new Exception("Could not link staff login account");
        mysqli_stmt_close($stmt);
    }

    // Keep the staff table password hash in sync with the users table.
    if ($newPassword !== '') {
        $hash = $hash ?? password_hash($newPassword, PASSWORD_DEFAULT);
        $stmt = mysqli_prepare($conn, "UPDATE staff SET password=? WHERE id=? AND salon_id=?");
        mysqli_stmt_bind_param($stmt, "sii", $hash, $id, $salonId);
        mysqli_stmt_execute($stmt);
        mysqli_stmt_close($stmt);
    }

    // Update the staff's salary record using the same fields shown in Create Staff Salary.
    if (!preg_match('/^\d{4}-\d{2}$/', $salaryMonth)) throw new Exception("Salary Month is required");
    $salaryData['commission_earnings'] = commissionMonthTotal($conn, $id, $salonId, $salaryMonth);
    if ($salaryData['working_days'] <= 0) $salaryData['working_days'] = (float)date('t', strtotime($salaryMonth . '-01'));
    $calc = salaryCalculate($salaryData);
    $monthDate = mysqli_real_escape_string($conn, $salaryMonth . '-01');
    if ($salaryId > 0) {
        $sql = "UPDATE staff_salaries SET salary_month='$monthDate',commission_earnings={$salaryData['commission_earnings']},working_days={$salaryData['working_days']},basic_salary={$salaryData['basic_salary']},hra={$salaryData['hra']},transport_allowance={$salaryData['transport_allowance']},other_allowance={$salaryData['other_allowance']},bonus={$salaryData['bonus']},overtime_hours={$salaryData['overtime_hours']},overtime_rate={$salaryData['overtime_rate']},paid_leave_days={$salaryData['paid_leave_days']},unpaid_leave_days={$salaryData['unpaid_leave_days']},half_days={$salaryData['half_days']},absent_days={$salaryData['absent_days']},pf_deduction={$salaryData['pf_deduction']},esi_deduction={$salaryData['esi_deduction']},tds_deduction={$salaryData['tds_deduction']},advance_deduction={$salaryData['advance_deduction']},other_deduction={$salaryData['other_deduction']},leave_deduction={$calc['leaveDed']},half_day_deduction={$calc['halfDed']},absent_deduction={$calc['absentDed']},gross_salary={$calc['gross']},total_deductions={$calc['ded']},net_salary={$calc['net']} WHERE id=$salaryId AND staff_id=$id AND salon_id=$salonId";
    } else {
        $sql = "INSERT INTO staff_salaries (salon_id,staff_id,salary_month,commission_earnings,working_days,basic_salary,hra,transport_allowance,other_allowance,bonus,overtime_hours,overtime_rate,paid_leave_days,unpaid_leave_days,half_days,absent_days,pf_deduction,esi_deduction,tds_deduction,advance_deduction,other_deduction,leave_deduction,half_day_deduction,absent_deduction,gross_salary,total_deductions,net_salary,status,created_by) VALUES ($salonId,$id,'$monthDate',{$salaryData['commission_earnings']},{$salaryData['working_days']},{$salaryData['basic_salary']},{$salaryData['hra']},{$salaryData['transport_allowance']},{$salaryData['other_allowance']},{$salaryData['bonus']},{$salaryData['overtime_hours']},{$salaryData['overtime_rate']},{$salaryData['paid_leave_days']},{$salaryData['unpaid_leave_days']},{$salaryData['half_days']},{$salaryData['absent_days']},{$salaryData['pf_deduction']},{$salaryData['esi_deduction']},{$salaryData['tds_deduction']},{$salaryData['advance_deduction']},{$salaryData['other_deduction']},{$calc['leaveDed']},{$calc['halfDed']},{$calc['absentDed']},{$calc['gross']},{$calc['ded']},{$calc['net']},'DRAFT',".(int)($decodedToken['data']['user_id'] ?? 0).") ON DUPLICATE KEY UPDATE working_days=VALUES(working_days),basic_salary=VALUES(basic_salary),hra=VALUES(hra),transport_allowance=VALUES(transport_allowance),other_allowance=VALUES(other_allowance),bonus=VALUES(bonus),overtime_hours=VALUES(overtime_hours),overtime_rate=VALUES(overtime_rate),paid_leave_days=VALUES(paid_leave_days),unpaid_leave_days=VALUES(unpaid_leave_days),half_days=VALUES(half_days),absent_days=VALUES(absent_days),pf_deduction=VALUES(pf_deduction),esi_deduction=VALUES(esi_deduction),tds_deduction=VALUES(tds_deduction),advance_deduction=VALUES(advance_deduction),other_deduction=VALUES(other_deduction),commission_earnings=VALUES(commission_earnings),leave_deduction=VALUES(leave_deduction),half_day_deduction=VALUES(half_day_deduction),absent_deduction=VALUES(absent_deduction),gross_salary=VALUES(gross_salary),total_deductions=VALUES(total_deductions),net_salary=VALUES(net_salary)";
    }
    if (!mysqli_query($conn, $sql)) throw new Exception("Could not update salary record: " . mysqli_error($conn));

    mysqli_commit($conn);
    echo json_encode(["status"=>true,"message"=>"Staff and salary updated successfully"]);
} catch (Throwable $e) {
    mysqli_rollback($conn);
    http_response_code(400);
    echo json_encode(["status"=>false,"message"=>$e->getMessage()]);
}
?>
