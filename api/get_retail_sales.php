<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("commission_helpers.php");
$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin","admin","user","staff"]);
commissionEnsureSchema($conn);
$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$sql = "SELECT rs.*, c.name AS customer_name,
        (SELECT COUNT(*) FROM retail_sale_items rsi WHERE rsi.sale_id = rs.id) AS items_count,
        (SELECT COALESCE(SUM(rsi.commission_amount),0) FROM retail_sale_items rsi WHERE rsi.sale_id = rs.id) AS commission_total
        FROM retail_sales rs LEFT JOIN customers c ON c.id = rs.customer_id WHERE 1=1";
if($salonId !== null) $sql .= " AND rs.salon_id='".(int)$salonId."'";
$role = $decodedToken['data']['role'] ?? '';
$tokenBranchId = intval($decodedToken['data']['branch_id'] ?? 0);
if($role === "user" && $tokenBranchId > 0) $sql .= " AND rs.branch_id='$tokenBranchId'";
$sql .= " ORDER BY rs.sale_date DESC, rs.id DESC";
$result = mysqli_query($conn,$sql);
if(!$result) invResponse(500,["status"=>false,"message"=>mysqli_error($conn)]);
$data=[];
while($row=mysqli_fetch_assoc($result)){
    $row['real_id']=(int)$row['id'];
    $row['commission_total']=(float)$row['commission_total'];
    $items=[];
    $ir=mysqli_query($conn,"SELECT rsi.*, p.name AS product_name, s.staff_name, s.commission_percent AS current_staff_commission FROM retail_sale_items rsi LEFT JOIN products p ON p.id=rsi.product_id LEFT JOIN staff s ON s.id=rsi.staff_id WHERE rsi.sale_id='".(int)$row['id']."' ORDER BY rsi.id ASC");
    if($ir) while($it=mysqli_fetch_assoc($ir)){
        foreach(['quantity','unit_price','total_price','commission_percent','commission_amount'] as $k) $it[$k]=(float)$it[$k];
        $it['real_id']=(int)$it['id']; $items[]=$it;
    }
    $row['items']=$items;
    $data[]=$row;
}
echo json_encode(["status"=>true,"data"=>$data]);
?>
