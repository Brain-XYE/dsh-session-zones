param(
    [Parameter(Mandatory = $true)]
    [string]$PayloadPath,
    [Parameter(Mandatory = $true)]
    [string]$ResultPath
)

# A standalone topmost WPF notice. All visible text arrives in the UTF-8 JSON
# payload, so this file stays ASCII-only for Windows PowerShell 5.1.
$ErrorActionPreference = 'Stop'

try {
    Add-Type -AssemblyName PresentationFramework
    Add-Type -AssemblyName PresentationCore
    Add-Type -AssemblyName WindowsBase
    Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class AttentionWindowStack {
    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    public static int[] OtherAlertTops(string title, long ownHandle) {
        var result = new List<int>();
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
            if (hWnd.ToInt64() == ownHandle || !IsWindowVisible(hWnd)) return true;
            var text = new StringBuilder(128);
            GetWindowText(hWnd, text, 128);
            if (text.ToString() != title) return true;
            RECT rect;
            if (GetWindowRect(hWnd, out rect)) result.Add(rect.Top);
            return true;
        }, IntPtr.Zero);
        return result.ToArray();
    }
}
'@

    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    $script:Notice = [System.IO.File]::ReadAllText($PayloadPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    Remove-Item -LiteralPath $PayloadPath -Force -ErrorAction SilentlyContinue
    $script:ResultPath = $ResultPath
    $script:Finished = $false
    $script:Window = $null
    $script:Timer = $null

    function Get-Brush([string]$hex) {
        return [System.Windows.Media.SolidColorBrush]::new(
            [System.Windows.Media.ColorConverter]::ConvertFromString($hex))
    }

    function New-Text([string]$text, [double]$size, [string]$color, [bool]$bold = $false) {
        $block = [System.Windows.Controls.TextBlock]::new()
        $block.Text = $text
        $block.FontSize = $size
        $block.Foreground = Get-Brush $color
        $block.TextWrapping = [System.Windows.TextWrapping]::Wrap
        if ($bold) { $block.FontWeight = [System.Windows.FontWeights]::SemiBold }
        return $block
    }

    $script:ButtonTemplateXaml = @'
<ControlTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
                 xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
                 TargetType="Button">
  <Border x:Name="frame"
          Background="{TemplateBinding Background}"
          BorderBrush="{TemplateBinding BorderBrush}"
          BorderThickness="{TemplateBinding BorderThickness}"
          CornerRadius="8"
          Padding="{TemplateBinding Padding}">
    <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center" />
  </Border>
  <ControlTemplate.Triggers>
    <Trigger Property="IsMouseOver" Value="True">
      <Setter TargetName="frame" Property="Opacity" Value="0.84" />
    </Trigger>
    <Trigger Property="IsPressed" Value="True">
      <Setter TargetName="frame" Property="Opacity" Value="0.64" />
    </Trigger>
    <Trigger Property="IsEnabled" Value="False">
      <Setter TargetName="frame" Property="Opacity" Value="0.38" />
    </Trigger>
  </ControlTemplate.Triggers>
</ControlTemplate>
'@

    $script:ScrollBarStyleXaml = @'
<Style xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
       xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
       TargetType="{x:Type ScrollBar}">
  <Setter Property="Width" Value="8" />
  <Setter Property="MinWidth" Value="8" />
  <Setter Property="Background" Value="Transparent" />
  <Setter Property="Template">
    <Setter.Value>
      <ControlTemplate TargetType="{x:Type ScrollBar}">
        <Grid Width="8" Background="Transparent">
          <Track x:Name="PART_Track" IsDirectionReversed="True" Focusable="False">
            <Track.DecreaseRepeatButton>
              <RepeatButton Command="{x:Static ScrollBar.PageUpCommand}" Focusable="False">
                <RepeatButton.Template>
                  <ControlTemplate TargetType="{x:Type RepeatButton}">
                    <Border Background="Transparent" />
                  </ControlTemplate>
                </RepeatButton.Template>
              </RepeatButton>
            </Track.DecreaseRepeatButton>
            <Track.Thumb>
              <Thumb MinHeight="22" Focusable="False">
                <Thumb.Template>
                  <ControlTemplate TargetType="{x:Type Thumb}">
                    <Border x:Name="thumb" Margin="2,0" Background="#454552" CornerRadius="2" />
                    <ControlTemplate.Triggers>
                      <Trigger Property="IsMouseOver" Value="True">
                        <Setter TargetName="thumb" Property="Background" Value="#6E6E80" />
                      </Trigger>
                      <Trigger Property="IsDragging" Value="True">
                        <Setter TargetName="thumb" Property="Background" Value="#9898AA" />
                      </Trigger>
                    </ControlTemplate.Triggers>
                  </ControlTemplate>
                </Thumb.Template>
              </Thumb>
            </Track.Thumb>
            <Track.IncreaseRepeatButton>
              <RepeatButton Command="{x:Static ScrollBar.PageDownCommand}" Focusable="False">
                <RepeatButton.Template>
                  <ControlTemplate TargetType="{x:Type RepeatButton}">
                    <Border Background="Transparent" />
                  </ControlTemplate>
                </RepeatButton.Template>
              </RepeatButton>
            </Track.IncreaseRepeatButton>
          </Track>
        </Grid>
      </ControlTemplate>
    </Setter.Value>
  </Setter>
</Style>
'@

    function New-Button([string]$text, [string]$background, [string]$foreground, [string]$stroke, [double]$size = 12.5) {
        $button = [System.Windows.Controls.Button]::new()
        $button.Content = $text
        $button.FontSize = $size
        $button.FontWeight = [System.Windows.FontWeights]::Normal
        $button.Foreground = Get-Brush $foreground
        $button.Background = Get-Brush $background
        $button.BorderBrush = Get-Brush $stroke
        $button.BorderThickness = [System.Windows.Thickness]::new(1)
        $button.Padding = [System.Windows.Thickness]::new(12, 4, 12, 4)
        $button.MinHeight = 29
        $button.Cursor = [System.Windows.Input.Cursors]::Hand
        $button.FocusVisualStyle = $null
        $button.Template = [System.Windows.Markup.XamlReader]::Parse($script:ButtonTemplateXaml)
        return $button
    }

    function Write-Result([string]$action) {
        if ($script:Finished) { return }
        $script:Finished = $true
        if ($script:Timer) { try { $script:Timer.Stop() } catch { } }
        try {
            $line = [ordered]@{ id = $script:Notice.id; action = $action } | ConvertTo-Json -Compress
            [System.IO.File]::WriteAllText($script:ResultPath, $line, [System.Text.UTF8Encoding]::new($false))
        } catch { }
        try {
            if ($script:Window -and $script:Window.IsVisible) { $script:Window.Close() }
        } catch { }
    }

    $notice = $script:Notice
    $approval = $notice.kind -eq 'approval'
    $failed = $notice.failed -eq $true
    $closing = '#2A2A2E'
    if ($approval) { $closing = '#3A2D17' }
    if ($failed) { $closing = '#5C2525' }
    $accent = '#6EE7A8'
    if ($failed) { $accent = '#FF7777' }
    if ($approval) { $accent = '#F0B54A' }

    $window = [System.Windows.Window]::new()
    $script:Window = $window
    $window.Title = 'DSH Session Zones Alert'
    $window.Width = [double]$notice.width
    $window.SizeToContent = [System.Windows.SizeToContent]::Height
    $window.MaxHeight = [Math]::Max(220, [System.Windows.SystemParameters]::WorkArea.Height - 24)
    $window.WindowStyle = [System.Windows.WindowStyle]::None
    $window.AllowsTransparency = $true
    $window.Background = [System.Windows.Media.Brushes]::Transparent
    $window.ShowInTaskbar = $false
    $window.ShowActivated = $false
    $window.Topmost = $true
    $window.ResizeMode = [System.Windows.ResizeMode]::NoResize
    $window.WindowStartupLocation = [System.Windows.WindowStartupLocation]::Manual
    $window.FontFamily = [System.Windows.Media.FontFamily]::new('Microsoft YaHei UI, Segoe UI')
    $window.Opacity = 0.0
    $window.Left = -32000
    $window.Top = -32000
    $window.Resources.Add(
        [System.Windows.Controls.Primitives.ScrollBar],
        [System.Windows.Markup.XamlReader]::Parse($script:ScrollBarStyleXaml))

    $root = [System.Windows.Controls.Border]::new()
    $root.Background = Get-Brush '#0A0A0C'
    $root.BorderBrush = Get-Brush $closing
    $root.BorderThickness = [System.Windows.Thickness]::new(1)
    $root.CornerRadius = [System.Windows.CornerRadius]::new(14)
    $root.Padding = [System.Windows.Thickness]::new(15, 13, 15, 13)
    $window.Content = $root

    $stack = [System.Windows.Controls.StackPanel]::new()
    $stack.Orientation = [System.Windows.Controls.Orientation]::Vertical
    $root.Child = $stack

    $header = [System.Windows.Controls.DockPanel]::new()
    $header.LastChildFill = $true
    $close = New-Button ([string][char]0x2715) '#00000000' '#9A9AA3' '#00000000' 12
    $close.Width = 26
    $close.Height = 24
    $close.MinHeight = 24
    $close.Padding = [System.Windows.Thickness]::new(0)
    $close.Margin = [System.Windows.Thickness]::new(4, -2, -3, 0)
    [System.Windows.Controls.DockPanel]::SetDock($close, [System.Windows.Controls.Dock]::Right)
    $close.Add_Click({ Write-Result 'dismiss' })
    [void]$header.Children.Add($close)

    $titleRow = [System.Windows.Controls.StackPanel]::new()
    $titleRow.Orientation = [System.Windows.Controls.Orientation]::Horizontal
    $badge = [System.Windows.Controls.Border]::new()
    $badge.Width = 23
    $badge.Height = 23
    $badge.CornerRadius = [System.Windows.CornerRadius]::new(7)
    $badge.Margin = [System.Windows.Thickness]::new(0, 0, 8, 0)
    $badge.VerticalAlignment = [System.Windows.VerticalAlignment]::Top
    $badge.Background = Get-Brush '#10261C'
    if ($approval) { $badge.Background = Get-Brush '#30250F' }
    if ($failed) { $badge.Background = Get-Brush '#2F1818' }
    $glyph = [System.Windows.Controls.TextBlock]::new()
    $glyph.Text = [string]$notice.badge
    $glyph.FontSize = 14
    $glyph.FontWeight = [System.Windows.FontWeights]::Bold
    $glyph.Foreground = Get-Brush $accent
    $glyph.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Center
    $glyph.VerticalAlignment = [System.Windows.VerticalAlignment]::Center
    $badge.Child = $glyph
    $titleText = New-Text ([string]$notice.title) 17 '#F5F5F7' $true
    $titleText.VerticalAlignment = [System.Windows.VerticalAlignment]::Center
    [void]$titleRow.Children.Add($badge)
    [void]$titleRow.Children.Add($titleText)
    [void]$header.Children.Add($titleRow)
    [void]$stack.Children.Add($header)

    $session = New-Text ([string]$notice.sessionTitle) 14.5 '#E8E8ED' $false
    $session.Margin = [System.Windows.Thickness]::new(0, 2, 0, 0)
    $session.TextTrimming = [System.Windows.TextTrimming]::CharacterEllipsis
    $session.TextWrapping = [System.Windows.TextWrapping]::NoWrap
    [void]$stack.Children.Add($session)

    if ($approval) {
        if ($notice.toolLabel) {
            $tool = New-Text ([string]$notice.toolLabel) 12 '#9C9CA6' $false
            $tool.Margin = [System.Windows.Thickness]::new(0, 4, 0, 0)
            [void]$stack.Children.Add($tool)
        }

        $reasonBox = [System.Windows.Controls.Border]::new()
        $reasonBox.Background = Get-Brush '#151518'
        $reasonBox.BorderBrush = Get-Brush '#26262B'
        $reasonBox.BorderThickness = [System.Windows.Thickness]::new(1)
        $reasonBox.CornerRadius = [System.Windows.CornerRadius]::new(9)
        $reasonBox.Padding = [System.Windows.Thickness]::new(10, 8, 10, 8)
        $reasonBox.Margin = [System.Windows.Thickness]::new(0, 8, 0, 0)
        $reasonScroll = [System.Windows.Controls.ScrollViewer]::new()
        $reasonScroll.VerticalScrollBarVisibility = [System.Windows.Controls.ScrollBarVisibility]::Auto
        $reasonScroll.HorizontalScrollBarVisibility = [System.Windows.Controls.ScrollBarVisibility]::Disabled
        $reasonScroll.MaxHeight = 88
        if ($notice.reason) {
            $reason = New-Text ([string]$notice.reason) 12.5 '#F0F0F3' $false
            $reason.LineHeight = 18
            $reasonScroll.Content = $reason
        }
        $reasonBox.Child = $reasonScroll
        $reasonBox.Visibility = [System.Windows.Visibility]::Collapsed
        if ($notice.reason) { $reasonBox.Visibility = [System.Windows.Visibility]::Visible }
        [void]$stack.Children.Add($reasonBox)

        if ($notice.command) {
            $commandBox = [System.Windows.Controls.Border]::new()
            $commandBox.Background = Get-Brush '#111114'
            $commandBox.BorderBrush = Get-Brush '#26262B'
            $commandBox.BorderThickness = [System.Windows.Thickness]::new(1)
            $commandBox.CornerRadius = [System.Windows.CornerRadius]::new(9)
            $commandBox.Padding = [System.Windows.Thickness]::new(10, 7, 10, 7)
            $commandBox.Margin = [System.Windows.Thickness]::new(0, 7, 0, 0)
            $commandScroll = [System.Windows.Controls.ScrollViewer]::new()
            $commandScroll.VerticalScrollBarVisibility = [System.Windows.Controls.ScrollBarVisibility]::Auto
            $commandScroll.HorizontalScrollBarVisibility = [System.Windows.Controls.ScrollBarVisibility]::Disabled
            $commandScroll.MaxHeight = 80
            $command = New-Text ([string]$notice.command) 12 '#F3F3F6' $false
            $command.FontFamily = [System.Windows.Media.FontFamily]::new('Cascadia Mono, Consolas, Courier New')
            $command.LineHeight = 17
            $commandScroll.Content = $command
            $commandBox.Child = $commandScroll
            [void]$stack.Children.Add($commandBox)
        }

        $actions = [System.Windows.Controls.StackPanel]::new()
        $actions.Orientation = [System.Windows.Controls.Orientation]::Horizontal
        $actions.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Right
        $actions.Margin = [System.Windows.Thickness]::new(0, 10, 0, 0)
        $details = New-Button ([string]$notice.labels.details) '#17171A' '#ECECF0' '#303036' 12
        $details.Margin = [System.Windows.Thickness]::new(0, 0, 6, 0)
        $details.Add_Click({ Write-Result 'details' })
        $reject = New-Button ([string]$notice.labels.reject) '#17171A' '#FF8A8A' '#3E272A' 12
        $reject.Margin = [System.Windows.Thickness]::new(0, 0, 6, 0)
        $reject.Add_Click({ Write-Result 'rejected' })
        $allow = New-Button ([string]$notice.labels.allow) '#2F6FE8' '#FFFFFF' '#2F6FE8' 12.5
        $allow.FontWeight = [System.Windows.FontWeights]::SemiBold
        $allow.Add_Click({ Write-Result 'allowed-once' })
        [void]$actions.Children.Add($details)
        [void]$actions.Children.Add($reject)
        [void]$actions.Children.Add($allow)
        [void]$stack.Children.Add($actions)
    } else {
        if ($notice.countLabel) {
            $repeat = New-Text ([string]$notice.countLabel) 12 '#9C9CA6' $false
            $repeat.Margin = [System.Windows.Thickness]::new(0, 5, 0, 0)
            [void]$stack.Children.Add($repeat)
        }
        $actions = [System.Windows.Controls.StackPanel]::new()
        $actions.Orientation = [System.Windows.Controls.Orientation]::Horizontal
        $actions.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Right
        $actions.Margin = [System.Windows.Thickness]::new(0, 7, 0, 0)
        $view = New-Button ([string]$notice.labels.view) '#202024' '#F4F4F6' '#34343B' 12
        $view.Add_Click({ Write-Result 'view' })
        [void]$actions.Children.Add($view)
        [void]$stack.Children.Add($actions)
    }

    $progressTrack = [System.Windows.Controls.Border]::new()
    $progressTrack.Height = 3
    $progressTrack.Margin = [System.Windows.Thickness]::new(0, 10, 0, 0)
    $progressTrack.Background = Get-Brush '#25252B'
    $progressTrack.CornerRadius = [System.Windows.CornerRadius]::new(1.5)
    $progressTrack.ClipToBounds = $true
    $progressFill = [System.Windows.Shapes.Rectangle]::new()
    $progressFill.Fill = Get-Brush $accent
    $progressFill.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Stretch
    $progressFill.VerticalAlignment = [System.Windows.VerticalAlignment]::Stretch
    $script:ProgressScale = [System.Windows.Media.ScaleTransform]::new(1.0, 1.0)
    $progressFill.RenderTransform = $script:ProgressScale
    $progressFill.RenderTransformOrigin = [System.Windows.Point]::new(0.0, 0.5)
    $progressTrack.Child = $progressFill
    [void]$stack.Children.Add($progressTrack)

    $timeout = [double]$notice.timeoutMs
    if ($timeout -lt 1000 -or $timeout -gt 60000) { $timeout = 10000 }
    $script:TimeoutMs = $timeout
    $script:Clock = $null
    $timer = [System.Windows.Threading.DispatcherTimer]::new()
    $script:Timer = $timer
    $timer.Interval = [TimeSpan]::FromMilliseconds(33)
    $timer.Add_Tick({
        if ($script:Finished -or $null -eq $script:Clock) { return }
        $remaining = $script:TimeoutMs - $script:Clock.Elapsed.TotalMilliseconds
        if ($remaining -le 0) {
            try { $script:ProgressScale.ScaleX = 0.0 } catch { }
            Write-Result 'timeout'
            return
        }
        try {
            $script:ProgressScale.ScaleX = [Math]::Max(0.0, [Math]::Min(1.0, $remaining / $script:TimeoutMs))
        } catch { }
    })

    $window.Add_Loaded({
        try {
            $script:Window.UpdateLayout()
            $area = [System.Windows.SystemParameters]::WorkArea
            $scale = 1.0
            try {
                $source = [System.Windows.PresentationSource]::FromVisual($script:Window)
                if ($source -and $source.CompositionTarget) {
                    $scale = $source.CompositionTarget.TransformFromDevice.M22
                }
            } catch { $scale = 1.0 }
            $own = [System.Windows.Interop.WindowInteropHelper]::new($script:Window).Handle.ToInt64()
            $mutex = [System.Threading.Mutex]::new($false, 'Local\DSH_Session_Zones_Alert_Layout')
            $locked = $false
            try {
                try { $locked = $mutex.WaitOne(1500) } catch { $locked = $true }
                $tops = @([AttentionWindowStack]::OtherAlertTops('DSH Session Zones Alert', $own) |
                    ForEach-Object { $_ * $scale } |
                    Where-Object { $_ -ge ($area.Top - 1.0) -and $_ -lt $area.Bottom })
                $top = $area.Bottom - $script:Window.ActualHeight - 18
                if ($tops.Count -gt 0) {
                    $highest = ($tops | Measure-Object -Minimum).Minimum
                    $top = [Math]::Min($top, $highest - 12 - $script:Window.ActualHeight)
                }
                $top = [Math]::Max($area.Top + 8, $top)
                $script:Window.Left = [Math]::Max($area.Left + 8, $area.Right - $script:Window.ActualWidth - 18)
                $script:Window.Top = $top
                $script:Window.Opacity = 1.0
            } finally {
                if ($locked) { try { $mutex.ReleaseMutex() } catch { } }
                try { $mutex.Dispose() } catch { }
            }
        } catch {
            $script:Window.Opacity = 1.0
        }
        $script:Clock = [System.Diagnostics.Stopwatch]::StartNew()
        try { $script:Timer.Start() } catch { }
    })
    $window.Add_Closed({ if (-not $script:Finished) { Write-Result 'dismiss' } })

    $window.ShowDialog() | Out-Null
} catch {
    try {
        [Console]::Error.WriteLine($_.Exception.ToString())
        [Console]::Error.Flush()
    } catch { }
    exit 1
}
