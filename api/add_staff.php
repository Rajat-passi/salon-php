<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("staff_salary_helpers.php");
include("commission_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

/*
 * Older installations of this project did not have login credentials on the
 * staff table. Keep the API deployment-friendly by creating the two columns
 * automatically if they are missing. The migration SQL is also shipped in
 * the project for clean database installs.
 */
function ensureStaffLoginColumns(mysqli $conn): bool {
    $columns = [];
    $result = mysqli_query($conn, "SHOW COLUMNS FROM staff");
    if (!$result) return false;
    while ($row = mysqli_fetch_assoc($result)) {
        $columns[strtolower($row['Field'])] = true;
    }

    if (!isset($columns['username'])) {
        if (!mysqli_query($conn, "ALTER TABLE staff ADD COLUMN username VARCHAR(100) NULL AFTER salon_id")) {
            return false;
        }
    }
    if (!isset($columns['commission_percent'])) {
        if (!mysqli_query($conn, "ALTER TABLE staff ADD COLUMN commission_percent DECIMAL(5,2) NOT NULL DEFAULT 0")) {
            return false;
        }
    }
    if (!isset($columns['password'])) {
        if (!mysqli_query($conn, "ALTER TABLE staff ADD COLUMN password VARCHAR(255) NULL AFTER username")) {
            return false;
        }
    }
    return true;
}

if (!ensureStaffLoginColumns($conn)) {
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Could not prepare staff login fields. Please run the staff login migration."]);
    exit;
}

$userId  = (int)($decodedToken['data']['user_id'] ?? 0);
$salonId = $decodedToken['data']['salon_id'] ?? null;

if (empty($salonId)) {
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Please select a salon/branch before creating staff."]);
    exit;
}

$data = json_decode(file_get_contents("php://input"), true);
if (!is_array($data)) $data = [];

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
$password        = (string)($data['password'] ?? '');

if ($staffName === '' || $email === '' || $phone === '' || $role === '' || $workingHours === '' ||
    $weekOff === '' || $reportingManager === '' || $status === '' || $username === '' || $password === '') {
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "All staff fields are required"]);
    exit;
}

if (!preg_match('/^[A-Za-z\s]+$/', $staffName)) {
    echo json_encode(["status" => false, "message" => "Staff Name must contain only English letters"]); exit;
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    echo json_encode(["status" => false, "message" => "Invalid email format"]); exit;
}
if (!preg_match('/^[0-9]{10}$/', $phone)) {
    echo json_encode(["status" => false, "message" => "Phone number must contain exactly 10 digits"]); exit;
}
if (!preg_match('/^[A-Za-z\s]+$/', $role)) {
    echo json_encode(["status" => false, "message" => "Role must contain only English letters"]); exit;
}
if (!preg_match('/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/', $workingHours)) {
    echo json_encode(["status" => false, "message" => "Working Hours must be in HH:MM format (e.g. 12:00)"]); exit;
}
if (!preg_match('/^[A-Za-z\s]+$/', $weekOff)) {
    echo json_encode(["status" => false, "message" => "Week-Off must contain only English letters"]); exit;
}
if ($commissionPercent < 0 || $commissionPercent > 100) {
    echo json_encode(["status" => false, "message" => "Commission % must be between 0 and 100"]); exit;
}
if (!preg_match('/^[A-Za-z\s]+$/', $reportingManager)) {
    echo json_encode(["status" => false, "message" => "R. M must contain only English letters"]); exit;
}
if (!in_array($status, ['Active', 'Inactive'], true)) {
    echo json_encode(["status" => false, "message" => "Invalid staff status"]); exit;
}
if (!preg_match('/^[A-Za-z0-9_.-]{3,100}$/', $username)) {
    echo json_encode(["status" => false, "message" => "Username must be 3-100 characters and may contain letters, numbers, dot, underscore or hyphen"]); exit;
}
if (strlen($password) < 8) {
    echo json_encode(["status" => false, "message" => "Password must be at least 8 characters"]); exit;
}

// Do not allow an admin to create an elevated application role through the
// staff's job-role field. The users table always receives role='staff'.
// The visible Role field remains the staff's job/designation.

if (!salaryEnsureTables($conn)) { http_response_code(500); echo json_encode(["status"=>false,"message"=>"Could not prepare staff salary table"]); exit; }
if (!commissionEnsureSchema($conn)) { http_response_code(500); echo json_encode(["status"=>false,"message"=>"Could not prepare staff commission feature"]); exit; }

mysqli_begin_transaction($conn);

try {
    // Username and email must be unique in the login table.
    $stmt = mysqli_prepare($conn, "SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1");
    if (!$stmt) throw new Exception("Could not validate login details");
    mysqli_stmt_bind_param($stmt, "ss", $username, $email);
    mysqli_stmt_execute($stmt);
    $dup = mysqli_stmt_get_result($stmt);
    if ($dup && mysqli_num_rows($dup) > 0) {
        mysqli_stmt_close($stmt);
        throw new Exception("Username or email already exists");
    }
    mysqli_stmt_close($stmt);

    // Keep the staff table's username unique as well.
    $stmt = mysqli_prepare($conn, "SELECT id FROM staff WHERE username = ? AND salon_id = ? LIMIT 1");
    if (!$stmt) throw new Exception("Could not validate staff username");
    $sid = (int)$salonId;
    mysqli_stmt_bind_param($stmt, "si", $username, $sid);
    mysqli_stmt_execute($stmt);
    $dupStaff = mysqli_stmt_get_result($stmt);
    if ($dupStaff && mysqli_num_rows($dupStaff) > 0) {
        mysqli_stmt_close($stmt);
        throw new Exception("Username already exists for this salon");
    }
    mysqli_stmt_close($stmt);

    $hashedPassword = password_hash($password, PASSWORD_DEFAULT);
    if ($hashedPassword === false) throw new Exception("Could not secure the password");

    // First create the login account. Its application role is always staff.
    $stmt = mysqli_prepare($conn, "INSERT INTO users (username, email, password, role, salon_id) VALUES (?, ?, ?, 'staff', ?)");
    if (!$stmt) throw new Exception("Could not prepare user account");
    mysqli_stmt_bind_param($stmt, "sssi", $username, $email, $hashedPassword, $sid);
    if (!mysqli_stmt_execute($stmt)) {
        $err = mysqli_stmt_error($stmt);
        mysqli_stmt_close($stmt);
        throw new Exception("Could not create login account: " . $err);
    }
    $newUserId = mysqli_insert_id($conn);
    mysqli_stmt_close($stmt);

    $stmt = mysqli_prepare($conn, "INSERT INTO staff (user_id, salon_id, staff_name, email, phone, role, working_hours, week_off, reporting_manager, commission_percent, status, username, password) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    if (!$stmt) throw new Exception("Could not prepare staff record");
    mysqli_stmt_bind_param($stmt, "iisssssssdsss", $newUserId, $sid, $staffName, $email, $phone, $role, $workingHours, $weekOff, $reportingManager, $commissionPercent, $status, $username, $hashedPassword);
    if (!mysqli_stmt_execute($stmt)) {
        $err = mysqli_stmt_error($stmt);
        mysqli_stmt_close($stmt);
        throw new Exception("Could not create staff record: " . $err);
    }
    $newStaffId = mysqli_insert_id($conn);
    mysqli_stmt_close($stmt);

    // The same Create Staff modal also creates the first monthly salary record.
    $salaryMonth = trim((string)($data['salary_month'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}$/', $salaryMonth)) throw new Exception("Salary Month is required");
    $monthDate = $salaryMonth . '-01';
    $salaryFields = ['working_days','basic_salary','hra','transport_allowance','other_allowance','bonus','overtime_hours','overtime_rate','paid_leave_days','unpaid_leave_days','half_days','absent_days','pf_deduction','esi_deduction','tds_deduction','advance_deduction','other_deduction'];
    $sd=[]; foreach($salaryFields as $f) $sd[$f]=salaryNum($data[$f]??0);
    if($sd['working_days']<=0) $sd['working_days']=(float)date('t',strtotime($monthDate));
    $calc=salaryCalculate($sd);
    $salaryStatus=strtoupper(trim((string)($data['salary_status']??'DRAFT')));
    if(!in_array($salaryStatus,['DRAFT','PAID'],true)) $salaryStatus='DRAFT';
    $paymentDate=trim((string)($data['payment_date']??''));
    $paymentDateVal=($salaryStatus==='PAID' && preg_match('/^\d{4}-\d{2}-\d{2}$/',$paymentDate)) ? "'".mysqli_real_escape_string($conn,$paymentDate)."'" : 'NULL';
    $paymentMethod=trim((string)($data['payment_method']??''));
    $note=trim((string)($data['note']??''));
    $pm=$paymentMethod!=='' ? "'".mysqli_real_escape_string($conn,$paymentMethod)."'" : 'NULL';
    $nt=$note!=='' ? "'".mysqli_real_escape_string($conn,$note)."'" : 'NULL';
    $monthEsc=mysqli_real_escape_string($conn,$monthDate);
    $salarySql="INSERT INTO staff_salaries (salon_id,staff_id,salary_month,commission_earnings,working_days,basic_salary,hra,transport_allowance,other_allowance,bonus,overtime_hours,overtime_rate,paid_leave_days,unpaid_leave_days,half_days,absent_days,pf_deduction,esi_deduction,tds_deduction,advance_deduction,other_deduction,leave_deduction,half_day_deduction,absent_deduction,gross_salary,total_deductions,net_salary,status,payment_date,payment_method,note,created_by) VALUES (".(int)$sid.",".(int)$newStaffId.",'$monthEsc',0,{$sd['working_days']},{$sd['basic_salary']},{$sd['hra']},{$sd['transport_allowance']},{$sd['other_allowance']},{$sd['bonus']},{$sd['overtime_hours']},{$sd['overtime_rate']},{$sd['paid_leave_days']},{$sd['unpaid_leave_days']},{$sd['half_days']},{$sd['absent_days']},{$sd['pf_deduction']},{$sd['esi_deduction']},{$sd['tds_deduction']},{$sd['advance_deduction']},{$sd['other_deduction']},{$calc['leaveDed']},{$calc['halfDed']},{$calc['absentDed']},{$calc['gross']},{$calc['ded']},{$calc['net']},'$salaryStatus',$paymentDateVal,$pm,$nt,".(int)$userId.")";
    if(!mysqli_query($conn,$salarySql)) throw new Exception("Could not create salary record: ".mysqli_error($conn));

    mysqli_commit($conn);

    echo json_encode([
        "status" => true,
        "message" => "Staff, login account and first salary record created successfully.",
        "staff_id" => $newStaffId,
        "user_id" => $newUserId,
        "username" => $username
    ]);
} catch (Throwable $e) {
    mysqli_rollback($conn);
    http_response_code(400);
    echo json_encode(["status" => false, "message" => $e->getMessage()]);
}

?>
