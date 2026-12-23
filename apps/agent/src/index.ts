const map = new Map<number, string>();

map.set(2, "C");
map.set(0, "A");
map.set(1, "B");
console.log(Array.from(map.values()));


const result = [];

for (let i = 0; i < map.size; i++) {
  result.push(map.get(i));
}

console.log(result);


const name = "Deepank";

function printName(){
  console.log(name)
}

printName();