<?php
function salaryEnsureTables($conn){
    $sql = "CREATE TABLE IF NOT EXISTS staff_salaries (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        salon_id INT NOT NULL,
        staff_id INT NOT NULL,
        salary_month DATE NOT NULL,
        commission_earnings DECIMAL(12,2) NOT NULL DEFAULT 0,
        working_days DECIMAL(6,2) NOT NULL DEFAULT 0,
        basic_salary DECIMAL(12,2) NOT NULL DEFAULT 0,
        hra DECIMAL(12,2) NOT NULL DEFAULT 0,
        transport_allowance DECIMAL(12,2) NOT NULL DEFAULT 0,
        other_allowance DECIMAL(12,2) NOT NULL DEFAULT 0,
        bonus DECIMAL(12,2) NOT NULL DEFAULT 0,
        overtime_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
        overtime_rate DECIMAL(12,2) NOT NULL DEFAULT 0,
        paid_leave_days DECIMAL(6,2) NOT NULL DEFAULT 0,
        unpaid_leave_days DECIMAL(6,2) NOT NULL DEFAULT 0,
        half_days DECIMAL(6,2) NOT NULL DEFAULT 0,
        absent_days DECIMAL(6,2) NOT NULL DEFAULT 0,
        pf_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        esi_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        tds_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        advance_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        other_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        leave_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        half_day_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        absent_deduction DECIMAL(12,2) NOT NULL DEFAULT 0,
        gross_salary DECIMAL(12,2) NOT NULL DEFAULT 0,
        total_deductions DECIMAL(12,2) NOT NULL DEFAULT 0,
        net_salary DECIMAL(12,2) NOT NULL DEFAULT 0,
        status ENUM('DRAFT','PAID') NOT NULL DEFAULT 'DRAFT',
        payment_date DATE NULL,
        payment_method VARCHAR(30) NULL,
        note TEXT NULL,
        created_by INT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_staff_salary_month (salon_id, staff_id, salary_month),
        KEY idx_staff_salary_salon_month (salon_id, salary_month),
        KEY idx_staff_salary_staff (staff_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    return mysqli_query($conn, $sql);
}

function salaryAuth($conn, $allowedRoles = ['super_admin','admin']){
    $decodedToken = verifyUserToken();
    checkRole($decodedToken, $allowedRoles);
    salaryEnsureTables($conn);
    return $decodedToken;
}

function salarySalonId($decodedToken, $requested = null){
    $role = $decodedToken['data']['role'] ?? '';
    if($role === 'super_admin' && $requested !== null && $requested !== '') return (int)$requested;
    return (int)($decodedToken['data']['salon_id'] ?? 0);
}

function salaryNum($v){
    $n = is_numeric($v) ? (float)$v : 0;
    return $n < 0 ? 0 : round($n, 2);
}

function salaryCalculate($d){
    $working = max(1, salaryNum($d['working_days'] ?? 0));
    $basic = salaryNum($d['basic_salary'] ?? 0);
    $daily = $basic / $working;
    $unpaid = salaryNum($d['unpaid_leave_days'] ?? 0);
    $half = salaryNum($d['half_days'] ?? 0);
    $absent = salaryNum($d['absent_days'] ?? 0);
    $leaveDed = round($daily * $unpaid, 2);
    $halfDed = round($daily * 0.5 * $half, 2);
    $absentDed = round($daily * $absent, 2);
    $overtime = round(salaryNum($d['overtime_hours'] ?? 0) * salaryNum($d['overtime_rate'] ?? 0), 2);
    $commission = salaryNum($d['commission_earnings'] ?? 0);
    $gross = round($basic + salaryNum($d['hra'] ?? 0) + salaryNum($d['transport_allowance'] ?? 0) + salaryNum($d['other_allowance'] ?? 0) + salaryNum($d['bonus'] ?? 0) + $overtime + $commission, 2);
    $ded = round($leaveDed + $halfDed + $absentDed + salaryNum($d['pf_deduction'] ?? 0) + salaryNum($d['esi_deduction'] ?? 0) + salaryNum($d['tds_deduction'] ?? 0) + salaryNum($d['advance_deduction'] ?? 0) + salaryNum($d['other_deduction'] ?? 0), 2);
    $net = round(max(0, $gross - $ded), 2);
    $paidDays = round(max(0, $working - $unpaid - ($half * 0.5) - $absent), 2);
    return compact('leaveDed','halfDed','absentDed','overtime','commission','gross','ded','net','paidDays');
}
?>
