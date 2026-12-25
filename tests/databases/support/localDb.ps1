# Runs SQL on a SQL Server LocalDB instance for localDb.ts: one JSON request per line in, one JSON answer per line out.
param([string] $Instance)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$connection = New-Object System.Data.SqlClient.SqlConnection "Server=(localdb)\$Instance;Integrated Security=true;Connect Timeout=60"
$connection.Open()
while ($null -ne ($line = [Console]::In.ReadLine())) {
    try {
        $rows = New-Object System.Collections.ArrayList
        $request = ConvertFrom-Json $line
        foreach ($statement in $request.statements) {
            $command = $connection.CreateCommand()
            $command.CommandText = $statement
            $reader = $command.ExecuteReader()
            while ($reader.Read()) {
                $values = @(for ($i = 0; $i -lt $reader.FieldCount; $i++) { , $(if ($reader.IsDBNull($i)) { $null } else { $reader.GetValue($i) }) })
                if ($request.asValues) { [void] $rows.Add($values); continue }
                $row = [ordered]@{}
                for ($i = 0; $i -lt $reader.FieldCount; $i++) { $row[$reader.GetName($i)] = $values[$i] }
                [void] $rows.Add($row)
            }
            $reader.Close()
        }
        $answer = @{ rows = $rows }
    } catch {
        if ($reader) { $reader.Close() }
        $answer = @{ error = "$($_.Exception.GetBaseException().Message)`nin: $statement" }
    }
    [Console]::Out.WriteLine((ConvertTo-Json $answer -Compress -Depth 5))
}
