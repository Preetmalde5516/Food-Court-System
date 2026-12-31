param([ValidateSet('start','stop','test','shell','verify','migrate')] [string]$Action = 'start',
      [string]$Bin = 'C:\Program Files\PostgreSQL\17\bin')
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../.local'
$data = Join-Path $root 'pgdata'
$passwordFile = Join-Path $root 'dev-password'
$ctl = Join-Path $Bin 'pg_ctl.exe'
function Invoke-DatabaseTool($Program, [string[]]$Arguments) {
    & (Join-Path $Bin $Program) @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed: $LASTEXITCODE" }
}
if ($Action -eq 'stop') {
    Invoke-DatabaseTool 'pg_ctl.exe' @('-D',$data,'stop','-m','fast')
    return
}
if (!(Test-Path $passwordFile)) {
    New-Item -ItemType Directory -Force -Path $root | Out-Null
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Set-Content -Path $passwordFile -Value ([Convert]::ToBase64String($bytes)) -Encoding ascii
}
if (!(Test-Path (Join-Path $data 'PG_VERSION'))) {
    Invoke-DatabaseTool 'initdb.exe' @('-D',$data,'-U','foodcourt_dev','-A','scram-sha-256',"--pwfile=$passwordFile",'-E','UTF8','--locale=C')
}
& $ctl -D $data status | Out-Null
if ($LASTEXITCODE -ne 0) {
    Invoke-DatabaseTool 'pg_ctl.exe' @('-D',$data,'-l',(Join-Path $root 'postgres.log'),'-o','-h 127.0.0.1 -p 55432','-w','start')
}
$oldPassword = $env:PGPASSWORD
try {
    $env:PGPASSWORD = Get-Content $passwordFile -TotalCount 1
    $connection = @('-X','-w','-h','127.0.0.1','-p','55432','-U','foodcourt_dev','-v','ON_ERROR_STOP=1')
    $psql = Join-Path $Bin 'psql.exe'
    if ($Action -eq 'verify') {
        # Only ever create and remove our own uniquely named scratch database.
        $scratch = 'foodcourt_check_' + [guid]::NewGuid().ToString('N')
        $admin = $connection + @('-d','postgres')
        Invoke-DatabaseTool 'psql.exe' ($admin + @('-c',"CREATE DATABASE $scratch TEMPLATE template0"))
        try {
            $test = $connection + @('-d',$scratch)
            foreach ($file in 'migrations/001_initial.sql','tests/checkout.sql','tests/legacy.sql') {
                Invoke-DatabaseTool 'psql.exe' ($test + @('-f',"$PSScriptRoot/$file"))
            }
            $migration = Get-Content -Raw "$PSScriptRoot/migrations/002_ordering.sql"
            if ($migration -notmatch 'COMMIT;\s*$') { throw 'Expected transactional migration' }
            ($migration -replace 'COMMIT;\s*$', 'ROLLBACK;') | & $psql @test
            if ($LASTEXITCODE) { throw 'Migration rehearsal failed' }
            foreach ($file in 'tests/rollback.sql','migrations/002_ordering.sql','migrations/003_cart.sql','migrations/004_menu.sql','migrations/005_notifications.sql','migrations/006_orders.sql','migrations/007_payments.sql','migrations/008_visits.sql','migrations/009_stall_directory.sql','migrations/010_checkout_contact.sql','migrations/011_court_admin.sql','migrations/012_storefronts.sql','migrations/013_counter_payments.sql','migrations/014_stall_sales.sql','migrations/015_pickup_contact.sql','migrations/016_ticket_phone.sql','migrations/017_owner_key_change.sql','migrations/018_preparations.sql','migrations/019_wait.sql','migrations/020_tokens.sql','migrations/021_hours.sql','migrations/022_extras.sql','migrations/023_reviews.sql','migrations/024_translations.sql','migrations/025_updates.sql','migrations/026_groups.sql','migrations/027_review_guards.sql','migrations/028_fifo_wait.sql','migrations/029_catalog.sql','tests/checkout.sql','tests/ordering.sql') {
                Invoke-DatabaseTool 'psql.exe' ($test + @('-f',"$PSScriptRoot/$file"))
            }
        } finally {
            Invoke-DatabaseTool 'psql.exe' ($admin + @('-c',"DROP DATABASE $scratch"))
        }
        return
    }
    $exists = & $psql @connection -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='foodcourt'"
    if ($LASTEXITCODE) { throw 'Connection failed' }
    if (!$exists) { Invoke-DatabaseTool 'psql.exe' ($connection + @('-d','postgres','-c','CREATE DATABASE foodcourt')) }
    $connection += @('-d','foodcourt')
    $installed = & $psql @connection -Atc "SELECT 1 FROM pg_namespace WHERE nspname='foodcourt'"
    if ($LASTEXITCODE) { throw 'Schema check failed' }
    if (!$installed) { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/001_initial.sql")) }
    if ($Action -eq 'migrate') {
        $upgraded = & $psql @connection -Atc "SELECT 1 FROM pg_namespace WHERE nspname='ordering'"
        if ($LASTEXITCODE) { throw 'Migration check failed' }
        if (!$upgraded) { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/002_ordering.sql")) }
        $cart = & $psql @connection -Atc "SELECT to_regprocedure('ordering.cart_details(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Cart migration check failed' }
        if ($cart -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/003_cart.sql")) }
        $menu = & $psql @connection -Atc "SELECT to_regprocedure('ordering.menu_stalls()') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Menu migration check failed' }
        if ($menu -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/004_menu.sql")) }
        $notifications = & $psql @connection -Atc "SELECT to_regprocedure('ordering.inbox(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Notification migration check failed' }
        if ($notifications -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/005_notifications.sql")) }
        $orders = & $psql @connection -Atc "SELECT to_regprocedure('ordering.visit_orders(uuid,uuid,uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Order migration check failed' }
        if ($orders -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/006_orders.sql")) }
        $payments = & $psql @connection -Atc "SELECT to_regprocedure('ordering.visit_payments(uuid,uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Payment migration check failed' }
        if ($payments -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/007_payments.sql")) }
        $visits = & $psql @connection -Atc "SELECT to_regprocedure('ordering.current_visit(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Visit migration check failed' }
        if ($visits -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/008_visits.sql")) }
        $directory = & $psql @connection -Atc "SELECT to_regprocedure('ordering.qr_stalls(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Stall directory migration check failed' }
        if ($directory -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/009_stall_directory.sql")) }
        $contact = & $psql @connection -Atc "SELECT to_regprocedure('ordering.checkout_contact(uuid,uuid,text,text)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Checkout contact migration check failed' }
        if ($contact -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/010_checkout_contact.sql")) }
        $directoryAdmin = & $psql @connection -Atc "SELECT to_regprocedure('ordering.court_directory(text)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Court admin migration check failed' }
        if ($directoryAdmin -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/011_court_admin.sql")) }
        $storefronts = & $psql @connection -Atc "SELECT to_regprocedure('ordering.storefronts(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Storefront migration check failed' }
        if ($storefronts -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/012_storefronts.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.collect_counter(uuid,text)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 013_counter_payments' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/013_counter_payments.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.stall_sales(uuid,date)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 014_stall_sales' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/014_stall_sales.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.pickup_contact(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 015_pickup_contact' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/015_pickup_contact.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.ticket_phone(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 016_ticket_phone' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/016_ticket_phone.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.change_owner_key(text,text)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 017_owner_key_change' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/017_owner_key_change.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.diet(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 018_preparations' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/018_preparations.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.kitchen(uuid,jsonb)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 019_wait' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/019_wait.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.display_token(uuid,uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 020_tokens' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/020_tokens.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.hours(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 021_hours' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/021_hours.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.extras(uuid,jsonb)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 022_extras' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/022_extras.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.review(uuid,uuid,uuid,int,text)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 023_reviews' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/023_reviews.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.translations(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 024_translations' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/024_translations.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.revision(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 025_updates' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/025_updates.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.party(uuid,text,text,uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 026_groups' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/026_groups.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.scoped_diet(uuid,uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 027_review_guards' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/027_review_guards.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.ticket_wait(uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 028_fifo_wait' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/028_fifo_wait.sql")) }
        $installed = & $psql @connection -Atc "SELECT to_regprocedure('ordering.catalog(uuid,uuid)') IS NOT NULL"
        if ($LASTEXITCODE) { throw 'Migration check failed: 029_catalog' }
        if ($installed -eq 'f') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/migrations/029_catalog.sql")) }
    }
    if ($Action -eq 'test') { Invoke-DatabaseTool 'psql.exe' ($connection + @('-f',"$PSScriptRoot/tests/checkout.sql")) }
    if ($Action -eq 'shell') { & $psql @connection }
    Write-Output 'foodcourt database: 127.0.0.1:55432'
} finally { $env:PGPASSWORD = $oldPassword }
