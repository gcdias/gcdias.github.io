cat <<'EOF' > ~/.bash_aliases
alias reboot-uefi='systemctl reboot --firmware-setup'
alias cls='clear'
alias upgrade='sudo apt update && sudo apt upgrade'
alias apt-install='sudo apt install'
alias apt-upgrade='sudo apt update && sudo apt upgrade'
alias apt-clean='sudo apt clean && sudo apt autoremove'
alias sys-upgrade='sudo do-release-upgrade'
alias edit='gnome-text-editor'

function reboot-win(){
    local winboot=$(efibootmgr -v | grep \*.*Windows | sed 's/\*//g;s/Boot//g' | awk '{print $1}')
    test -z "${winboot}" && echo "Windows boot entry not found." && return 1
    #sudo systemctl reboot --boot-loader-entry="${winboot}"
    echo -e "\e[1;93mWarning: Rebooting into Windows \e[0m(boot entry ${winboot}).\nPress \e[1;92mCtrl+C\e[0m to cancel or \e[1;92mpassword\e[0m to continue."
    sudo efibootmgr -n "${winboot}" 1>/dev/null
    systemctl reboot -i
}

function git-config(){
    local p=("${1}" "${2}" "${3}")
    test -z "${p[2]}" && p=($(zenity --forms --text="Git Config" --add-entry="email" --add-entry="username" --add-combo="Scope" --combo-values="Local|Global" --separator=" "))
    test -z "${p[0]}" && echo "Email is required." && return 1
    test -z "${p[1]}" && echo "Username is required." && return 1
    case "${p[2],,}" in
        local)  git config user.email "${p[0]}" && git config user.name "${p[1]}" ;;
        global) git config --global user.email "${p[0]}" && git config --global user.name "${p[1]}" ;;
        *) echo "Usage: git-config [<email> <username> <local|global>]" && return 1;;
    esac
    test $? -eq 0 && echo "Git config updated." || "Error updating Git config."
}

function grub-theme(){
    local d="/boot/grub/themes"
    test ! -d "${d}" && echo "Grub themes directory not found." && return 1
    local c="/etc/default/grub"
    test ! -f "${c}" && echo "Grub config file not found." && return 1
    local a=($(ls ${d}))
    local theme=$(zenity --forms --text="Set Grub Theme" --add-combo="Theme" --combo-values="$(sed 's, ,|,g' <<<${a[@]})" --separator=" ")
    test ! -f "$d/$theme/theme.txt" && echo "Theme file not found." && return 1
    if grep -q "GRUB_THEME=" "${c}"; then
        sudo sed -i "s|GRUB_THEME=.*|GRUB_THEME=\"${d}/${theme}/theme.txt\"|g" "${c}"
    else
        echo "GRUB_THEME=\"${d}/${theme}/theme.txt\"" | sudo tee -a "${c}" >/dev/null
    fi
    sudo update-grub
    echo "Grub theme set to ${theme}."
}

function gtk-theme(){
    local t="$1"
    test ! -f "$t" && t=$(zenity --file-selection --title="Select GTK Theme File" --file-filter="*.css")
    test ! -f "$t" && echo "GTK theme file not found." && return 1
    cat $t > ~/.config/gtk-4.0/gtk.css
    nautilus -q
    echo "GTK theme applied from ${t}."
}

function ffmpeg-avif() {
    test -z "$1" && echo "Usage: ffmpeg-avif [-r=remove original file] [<quality>] <file1> [file2 ...]" && return 1
    case "$1" in -r) rem=y; shift ;; esac
    test -n "$(grep -oP "\d+" <<<"${1}")" && args+=(-crf "${1}") && shift
    args=(-c:v libaom-av1 -crf ${qual:-28})
    for i in "$@"; do
        o=$(basename $i);
        o=${o%%\?*}
        o="${o%.*}.avif"
        ffmpeg -hide_banner -loglevel quiet -stats -i "${i}" "${args[@]}" "${o}" && case "${rem,,}" in y) rm "${i}" ;; esac
    done
}
alias ff-avif='ffmpeg-avif'

function ffmpeg-heic() {
    test -z "$1" && echo "Usage: ffmpeg-heic [-r=remove original file] [<quality>] <file1> [file2 ...]" && return 1
    case "$1" in -r) rem=y; shift ;; esac
    test -n "$(grep -oP "\d+" <<<"${1}")" && args+=(-crf "${1}") && shift

    for i in "$@"; do
        o=$(basename $i);
        o=${o%%\?*}
        o="${o%.*}.heic"
        echo -ne "$(basename $i) -> ${o}"
        heif-enc -q ${qual:-85} $i -o ${o} && case "${rem,,}" in y) rm "${i}" ;; esac
        echo
    done
}
alias ff-heic='ffmpeg-heic'

function ffmpeg-hevc() {
    test -z "$1" && echo "Usage: ffmpeg-hevc [-r=remove original file] [<quality>] <file1> [file2 ...]" && return 1
    case "$1" in -r) rem=y; shift ;; esac
    test -n "$(grep -oP "\d+" <<<"${1}")" && args+=(-crf "${1}") && shift
    args=(-c:v libx265 -crf ${qual:-28})
    for i in "$@"; do
        o=$(basename $i);
        o=${o%%\?*}
        o="${o%.*}-HEVC.mp4"
        echo "output ${o}"
        ffmpeg -hide_banner -loglevel quiet -stats -i "${i}" "${args[@]}" "${o}" &&
            touch -r "${i}" "${o}" &&
            case "${rem,,}" in y) rm "${i}" ;; esac
    done
}
alias ff-hevc='ffmpeg-hevc'

function ffmpeg-cut() {
    test -z "$1" && echo "Usage: ffmpeg-cut [-r=remove original file] <start_time>[-<end_time>] <file1> [file2 ...]" && return 1
    case "$1" in -r) rem=y; shift ;; esac
    IFS='-' read -ra c <<< "$1"; shift
    args=(-c copy)
    test -n "$(grep -oP "\d{2}:\d{2}" <<<"${c[0]}")" && args+=(-ss "${c[0]}")
    test -n "$(grep -oP "\d{2}:\d{2}" <<<"${c[1]}")" && args+=(-to "${c[1]}")
    for i in "$@"; do
        o=$(basename $i);
        o=${o%%\?*}
        o="${o%.*}-cut.mp4"
        ffmpeg -hide_banner -i "${i}" "${args[@]}" "${o}" && case "${rem,,}" in y) rm "${i}" ;; esac
    done
}
alias ff-cut='ffmpeg-cut'

function ff-join() {
    test -z "$1" && echo "Usage: ff-join [-r=remove original file] <file1> [file2 ...]" && return 1
    case "$1" in -r) rem=y; shift ;; esac
    local o=$(basename $1);
    o=${o%%\?*}
    o="${o%.*}-join.mp4"
    local r=()
    for i in "$@"; do
    	echo "file '${i}'" >> joinlist.txt
    	r+=($i)
    done
    ffmpeg -hide_banner -loglevel quiet -stats -f concat -safe 0 -i joinlist.txt -c copy $o && \
     rm joinlist.txt && \
     case $rem in y) for i in "${r[@]}"; do rm $i; done;; esac 
}

function ff-tag() {
    test -z "$1" && echo "Usage: ff-tag [-t|--tag tagname] <files>" && return 1
    local f=".*"
    case "$1" in -t|--tag) f="${2}=.*"; shift 2;; esac
    for i in "$@"; do
        echo -e "\n$(basename $i):"
        ffprobe -hide_banner -loglevel quiet -show_entries format_tags -show_entries stream_tags "$i" | grep -oE "$f"
    done
}

# example usage: install-gnome-extension blur-my-shell@aunetx caffeine@patapon.info
function install-gnome-extensions() {
    test -z "$1" && echo "Usage: install-gnome-extension <user-ids>..." && return 1
    local id
    local ids=("$@")
    while [ -n "$id" ]; do
        id="$1"
        dbus-send --type=method_call --dest=org.gnome.Shell /org/gnome/Shell org.gnome.Shell.Extensions.InstallRemoteExtension string:'${id}'
        shift
    done
    echo "Extension(s) ${ids[@]} installed. You may need to restart GNOME Shell (Alt+F2, r, Enter) to activate it."
}

update-gc-extensions(){
    local dext=(gnome-menu gnome-shader gnome-tint)
    local t
    test -z "$1" && ext=("${dext[@]}") || ext=("$@")
    for i in ${ext[@]}; do
        if [[ " ${dext[@]} " =~ " ${i} " ]]; then
            t="/tmp/${i}.zip"
            wget -qO "$t" "https://gcdias.github.io/gnome-extensions/${i}-latest.zip" && gnome-extensions install "$t" --force && rm "$t" && echo "Extension ${i} updated."
        fi
    done
}

function alias-update(){
    curl -s "https://gcdias.github.io/ubuntu-setup/sw/scripts/alias.sh" | bash
    read -p "Press any key to exit and update alias" a && exit 0
}

function palette(){
    test -n "$1" && echo "Escape codes \e[<XX>[;<YY>]m"
    for a in {30..37}; do echo -ne "\e[${a}m● ${a} "; done; echo -e "\e[0;0m"
    for a in {90..97}; do echo -ne "\e[${a}m● ${a} "; done; echo -e "\e[0;0m"
    for a in {40..47}; do echo -ne "\e[${a}m  ${a} "; done; echo -e "\e[0;0m"
    for a in {100..107}; do echo -ne "\e[${a}m ${a} "; done; echo -e "\e[0;0m"
    echo
}

function set-ps1(){
 local c1=44 c2=104 c3=34 c4=94
 test -n "$2" && c1=$(($2+40)) && c2=$(($2+100)) && c3=$(($2+30)) && c4=$(($2+90))
 case "$1" in
    0) source ~/.bashrc;;
    1) PS1="\[\e[${c3}m\]🭨\[\e[0;${c1}m\]\u \[\e[${c4}m\]🭨\[\e[0;${c2}m\]\h \[\e[0;${c4};7m\]🭨\[\e[27m\]\w\[\e[0m\]\\$ ";;
    2) PS1="\[\e[${c3}m\]🭨\[\e[0;${c1};1m\]\u\[\e[0;${c3};7m\]🭨\[\e[0;${c4}m\]🭨\[\e[0;${c2};1m\]\h\[\e[0;${c4};7m\]🭨\[\e[27;1m\]\w\[\e[0m\]\\$ ";;
    *) echo "Usage: set-ps1 [0|1|2] [color 0=black to 7=white]" && return 1;;
 esac
}

function alias-help(){
echo -e "Functions and alias added to your shell:

\e[1;92malias      :\e[0;2m reboot-uefi, reboot-win, cls, upgrade/apt-upgrade, apt-install apt-clean, sys-upgrade, edit\e[0m

\e[1;92minstall-gnome-extensions :\e[0;2m Install GNOME extensions.\e[0m
\e[1;92mgit-config :\e[0;2m Configure Git user email and username.\e[0m
\e[1;92mgrub-theme :\e[0;2m Set GRUB available theme.\e[0m
\e[1;92mgtk-theme  :\e[0;2m Configure GTK theme.\e[0m
\e[1;92mff-avif    :\e[0;2m Convert images to AVIF format using ffmpeg.\e[0m
\e[1;92mff-hevc    :\e[0;2m Convert videos to HEVC format using ffmpeg.\e[0m
\e[1;92mff-cut     :\e[0;2m Cut videos using ffmpeg.\e[0m
\e[1;92mff-tag     :\e[0;2m Show metadata tags of media files using ffprobe.\e[0m
\e[1;92mpalette    :\e[0;2m Display ansi colors of current terminal\e[0m
\e[1;92mset-ps1    :\e[0;2m Change the color of the PS1 prompt (0=reset,1 or 2)\e[0m
\e[1;92mupdate-gc-extensions:\e[0;2m Update gcdias GNOME extensions.\e[0m

\e[1;92malias-update:\e[0;2m Update alias script to latest\e[0m
"
}

echo -e "$(lsb_release -ds) kernel $(uname -r). Type \e[1;92malias-help\e[0m or press \e[1;92m<F12>\e[0m to show extra functions and alias.\n"
bind '"\e[24~":"alias-help\n"'
set-ps1 2

EOF