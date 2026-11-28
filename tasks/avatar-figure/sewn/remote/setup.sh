# Builds GarmentCode and its simulator on the rented machine (run once).
set -e
mkdir -p /work && cd /work
[ -d GarmentCode ] || git clone -q --depth 1 https://github.com/maria-korosteleva/GarmentCode.git
[ -d NvidiaWarp-GarmentCode ] || git clone -q --depth 1 https://github.com/maria-korosteleva/NvidiaWarp-GarmentCode.git
apt-get update -qq && apt-get install -y -qq libcairo2 > /dev/null
python3 -m pip install -q -e GarmentCode 'numpy<2'
cd NvidiaWarp-GarmentCode
chmod +x tools/packman/packman
python3 build_lib.py --cuda_path "${CUDA_HOME:-/usr/local/cuda}" --no_verbose
python3 -m pip install -q -e .
python3 -c "import warp as wp; wp.init(); print(wp.get_devices())"

touch /work/.ready
