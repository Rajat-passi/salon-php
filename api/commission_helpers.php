<?php
/* Staff commission helpers. Designed to be safe on existing/shared-hosting DBs. */
function commissionTableExists($conn, $table){
    $table = mysqli_real_escape_string($conn, $table);
    $r = mysqli_query($conn, "SHOW TABLES LIKE '$table'");
    return $r && mysqli_num_rows($r) > 0;
}
function commissionEnsureColumn($conn, $table, $column, $definition){
    if(!commissionTableExists($conn,$table)) return true;
    $t=mysqli_real_escape_string($conn,$table); $c=mysqli_real_escape_string($conn,$column);
    $r=mysqli_query($conn,"SHOW COLUMNS FROM `$t` LIKE '$c'");
    if($r && mysqli_num_rows($r)>0) return true;
    return (bool)mysqli_query($conn,"ALTER TABLE `$t` ADD COLUMN `$c` $definition");
}
function commissionEnsureSchema($conn){
    static $done=false; if($done) return true;
    if(!commissionTableExists($conn,'staff')) return false;
    if(!commissionEnsureColumn($conn,'staff','commission_percent','DECIMAL(5,2) NOT NULL DEFAULT 0')) return false;
    if(commissionTableExists($conn,'staff_salaries') && !commissionEnsureColumn($conn,'staff_salaries','commission_earnings','DECIMAL(12,2) NOT NULL DEFAULT 0')) return false;
    if(commissionTableExists($conn,'retail_sale_items')){
        if(!commissionEnsureColumn($conn,'retail_sale_items','staff_id','INT NULL')) return false;
        if(!commissionEnsureColumn($conn,'retail_sale_items','commission_percent','DECIMAL(5,2) NOT NULL DEFAULT 0')) return false;
        if(!commissionEnsureColumn($conn,'retail_sale_items','commission_amount','DECIMAL(12,2) NOT NULL DEFAULT 0')) return false;
    }
    if(commissionTableExists($conn,'job_cart_services')){
        if(!commissionEnsureColumn($conn,'job_cart_services','commission_percent','DECIMAL(5,2) NOT NULL DEFAULT 0')) return false;
    }
    if(commissionTableExists($conn,'invoice_items')){
        if(!commissionEnsureColumn($conn,'invoice_items','staff_id','INT NULL')) return false;
        if(!commissionEnsureColumn($conn,'invoice_items','commission_percent','DECIMAL(5,2) NOT NULL DEFAULT 0')) return false;
        if(!commissionEnsureColumn($conn,'invoice_items','commission_amount','DECIMAL(12,2) NOT NULL DEFAULT 0')) return false;
    }
    $sql="CREATE TABLE IF NOT EXISTS staff_commissions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        salon_id INT NOT NULL,
        staff_id INT NOT NULL,
        source_type VARCHAR(20) NOT NULL,
        source_id INT NOT NULL,
        source_item_id INT NOT NULL,
        sale_date DATE NOT NULL,
        base_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        commission_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
        commission_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status ENUM('PENDING','PAID','CANCELLED') NOT NULL DEFAULT 'PENDING',
        salary_id INT NULL,
        paid_at DATETIME NULL,
        created_by INT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY(id),
        UNIQUE KEY uq_staff_commission_source(source_type,source_item_id),
        KEY idx_staff_commission_staff_date(staff_id,sale_date),
        KEY idx_staff_commission_salon_date(salon_id,sale_date),
        KEY idx_staff_commission_status(status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    if(!mysqli_query($conn,$sql)) return false;
    $done=true; return true;
}
function commissionRate($conn,$staffId,$salonId){
    $staffId=(int)$staffId; $salonId=(int)$salonId;
    if($staffId<=0 || $salonId<=0) return 0.0;
    $r=mysqli_query($conn,"SELECT commission_percent FROM staff WHERE id=$staffId AND salon_id=$salonId AND status='Active' LIMIT 1");
    if(!$r || mysqli_num_rows($r)===0) return null;
    $row=mysqli_fetch_assoc($r); return min(100,max(0,(float)($row['commission_percent']??0)));
}
function commissionMonthTotal($conn,$staffId,$salonId,$month){
    $staffId=(int)$staffId; $salonId=(int)$salonId;
    if(!preg_match('/^\d{4}-\d{2}$/',$month)) return 0.0;
    $m=mysqli_real_escape_string($conn,$month);
    $r=mysqli_query($conn,"SELECT COALESCE(SUM(commission_amount),0) total FROM staff_commissions WHERE staff_id=$staffId AND salon_id=$salonId AND DATE_FORMAT(sale_date,'%Y-%m')='$m' AND status<>'CANCELLED'");
    if(!$r) return 0.0; return round((float)(mysqli_fetch_assoc($r)['total']??0),2);
}
function commissionRefreshSalary($conn,$salaryId,$staffId,$salonId,$salaryMonth){
    if($salaryId<=0) return 0.0;
    $total=commissionMonthTotal($conn,$staffId,$salonId,$salaryMonth);
    mysqli_query($conn,"UPDATE staff_salaries SET commission_earnings='$total' WHERE id=".(int)$salaryId." AND staff_id=".(int)$staffId." AND salon_id=".(int)$salonId);
    return $total;
}
function commissionMarkMonthPaid($conn,$staffId,$salonId,$month,$salaryId,$paidAt){
    $m=mysqli_real_escape_string($conn,$month); $paid=mysqli_real_escape_string($conn,$paidAt);
    return mysqli_query($conn,"UPDATE staff_commissions SET status='PAID',salary_id=".(int)$salaryId.",paid_at='$paid' WHERE staff_id=".(int)$staffId." AND salon_id=".(int)$salonId." AND DATE_FORMAT(sale_date,'%Y-%m')='$m' AND status='PENDING'");
}
?>
