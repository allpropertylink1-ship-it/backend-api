@echo off
sftp -i "C:\Users\User\.ssh\apl_cpanel" -b - uurpnicr@experts2.itexpertskenya.co.ke <<EOF
put C:\Users\User\AppData\Local\Temp\opencode\apl-deploy\x-unzip.php /home/uurpnicr/public_html/api.allpropertylink.co.ke/x-unzip.php
EOF