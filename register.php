<?php
include("config/database.php");
include("config/account_registration.php");
// include("config.php");

$message = "";

if(isset($_POST['register'])){

    $username = $_POST['username'];
    $email = $_POST['email'];
    $password = password_hash($_POST['password'], PASSWORD_DEFAULT);

    $check = mysqli_query($conn, "SELECT * FROM users WHERE email='$email'");

    if(mysqli_num_rows($check) > 0){

        $message = "Email Already Exists";

    } else {

        // Standalone registration creates a fresh salon first and stores
        // that auto-generated salon id on the new admin account.
        mysqli_begin_transaction($conn);

        $salonId = createSalonForAccount($conn, $username);

        if($salonId === false){
            mysqli_rollback($conn);
            $message = "Could not create salon";
        } else {
            $usernameEsc = mysqli_real_escape_string($conn, $username);
            $emailEsc = mysqli_real_escape_string($conn, $email);

            $query = "INSERT INTO users
            (username, email, password, role, salon_id)
            VALUES
            ('$usernameEsc', '$emailEsc', '$password', 'admin', $salonId)";

            if(mysqli_query($conn,$query)){
                mysqli_commit($conn);
                $message = "Registration Successful";
            } else {
                mysqli_rollback($conn);
                $message = "Could not create account";
            }
        }
    }
}
?>

<!DOCTYPE html>
<html>
<head>
    <title>Register</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>

<div class="container">

    <h2>Register</h2>

    <form method="POST">

        <input type="text" name="username" placeholder="Username" required>

        <input type="email" name="email" placeholder="Email" required>

        <input type="password" name="password" placeholder="Password" required>

        <button type="submit" name="register">Register</button>

    </form>

    <p><?php echo $message; ?></p>

    <a href="login.php">Already have account?</a>

</div>

</body>
</html>