# checked on 2026-04-28
#curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | sudo gpg --dearmor --yes -o /usr/share/keyrings/microsoft-edge.gpg
#printf '%s\n' \
#'Types: deb' \
#'URIs: https://packages.microsoft.com/repos/edge' \
#'Suites: stable' \
#'Components: main' \
#'Signed-By: /usr/share/keyrings/microsoft-edge.gpg' \
#'Architectures: amd64' |
#sudo tee /etc/apt/sources.list.d/microsoft-edge.sources > /dev/null

f=("/etc/apt/sources.list.d/microsoft-edge.list", "/usr/share/keyrings/microsoft-edge.gpg")

function addGpg(){
  curl -fsSLC https://packages.microsoft.com/keys/microsoft.asc | sudo gpg --dearmor -o "${f[1]}"
  echo "deb [arch=amd64 signed-by=${f[1]}] https://packages.microsoft.com/repos/edge stable main" | sudo tee ${f[0]}
  sudo apt update
}

test ! -f "${f[0]}" && test ! -f "${f[1]}" && addGpg

sudo apt install microsoft-edge-stable -y